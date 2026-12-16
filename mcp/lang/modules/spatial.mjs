// Spatial readback: an entity's box, axes, attachment points and whether it is in shot, each read in one request,
// plus plain helpers (obb corners, local/world frames, box relations) that placement.mjs imports.

const D2R = Math.PI / 180;
const r3 = v => v.map(x => Number(x.toFixed(3)));
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// The game's entity rotation (degrees, rotation order 2 = ZXY: R = Rz * Rx * Ry) as right (+X), forward (+Y), up (+Z).
export function axesFromRotation([rx, ry, rz]) {
  const [x, y, z] = [rx * D2R, ry * D2R, rz * D2R];
  const cx = Math.cos(x), sx = Math.sin(x), cy = Math.cos(y), sy = Math.sin(y), cz = Math.cos(z), sz = Math.sin(z);
  const right = [cz * cy - sz * sx * sy, sz * cy + cz * sx * sy, -cx * sy];
  const forward = [-sz * cx, cz * cx, sx];
  const up = [cz * sy + sz * sx * cy, sz * sy - cz * sx * cy, cx * cy];
  return { right, forward, up };
}
// A frame { pos, right, forward, up }: local [x, y, z] (metres along right, forward, up) to world, and back.
export const toWorld = (f, l) => add(f.pos, add(mul(f.right, l[0]), add(mul(f.forward, l[1]), mul(f.up, l[2]))));
export const toLocal = (f, w) => { const d = sub(w, f.pos); return [dot(d, f.right), dot(d, f.forward), dot(d, f.up)]; };
// The 8 world corners of a model box (min/max in the model's own frame), bottom face first.
export function obbCorners(f, min, max) {
  const out = [];
  for (const z of [min[2], max[2]]) for (const y of [min[1], max[1]]) for (const x of [min[0], max[0]]) out.push(toWorld(f, [x, y, z]));
  return out;
}
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = v => { const n = Math.hypot(...v); return n > 1e-9 ? mul(v, 1 / n) : null; };
const span = (pts, L) => { let lo = Infinity, hi = -Infinity; for (const p of pts) { const d = dot(p, L); if (d < lo) lo = d; if (d > hi) hi = d; } return [lo, hi]; };
// A box's 3 edge directions from its corners (bottom face first: 0 -> 1 is +X, 0 -> 2 is +Y, 0 -> 4 is +Z), unit or null.
const edgeAxes = c => [unit(sub(c[1], c[0])), unit(sub(c[2], c[0])), unit(sub(c[4], c[0]))];
// How box a sits against box b. A box is { corners } (spatial.box gives them) and b also needs { frame, min, max }.
// Contact, overlap and separation come from a full separating-axis test on the 15 axes (3 face normals of each box and
// the 9 edge cross products), so turned boxes are exact. separationM > 0: the boxes are apart by at least that much along
// the best separating axis (separatingAxis); < 0: they interpenetrate and penetrationM = -separationM is the smallest push
// that parts them. Per axis of b (axes.x|y|z): gap (a's extent against b's, > 0 apart, < 0 the push-out through the
// nearer face), overlap (the length the two extents share), side (which side of b a's centre is on).
export function relationOf(a, b, { touchM = 0.05 } = {}) {
  const bc = b.corners && b.corners.length === 8 ? b.corners : obbCorners(b.frame, b.min, b.max);
  const ac = a.corners;
  const pts = ac.map(c => toLocal(b.frame, c));
  const lo = [0, 1, 2].map(i => Math.min(...pts.map(p => p[i]))), hi = [0, 1, 2].map(i => Math.max(...pts.map(p => p[i])));
  const names = [['left', 'right'], ['back', 'front'], ['bottom', 'top']], axes = ['x', 'y', 'z'];
  const per = {};
  axes.forEach((k, i) => {
    const below = b.min[i] - hi[i], above = lo[i] - b.max[i];
    const gap = Math.max(below, above);
    const side = (lo[i] + hi[i]) / 2 >= (b.min[i] + b.max[i]) / 2 ? names[i][1] : names[i][0];
    const overlap = Math.max(0, Math.min(hi[i], b.max[i]) - Math.max(lo[i], b.min[i]));
    per[k] = { gap: Number(gap.toFixed(3)), side, overlap: Number(overlap.toFixed(3)), penetration: gap < 0 ? Number((-gap).toFixed(3)) : 0 };
  });
  // Separating-axis test on the 15 candidate axes.
  const A = edgeAxes(ac), B = [b.frame.right, b.frame.forward, b.frame.up].map(unit);
  const cand = [];
  A.forEach((v, i) => v && cand.push([`a.${axes[i]}`, v]));
  B.forEach((v, i) => v && cand.push([`b.${axes[i]}`, v]));
  A.forEach((u, i) => B.forEach((v, j) => { const c = u && v && unit(cross(u, v)); if (c && Math.hypot(...cross(u, v)) > 1e-6) cand.push([`a.${axes[i]}×b.${axes[j]}`, c]); }));
  let sepM = -Infinity, sepAxis = null;
  for (const [name, L] of cand) {
    const [al, ah] = span(ac, L), [bl, bh] = span(bc, L);
    const s = Math.max(bl - ah, al - bh);
    if (s > sepM) { sepM = s; sepAxis = name; }
  }
  if (!cand.length) sepM = Math.max(...axes.map(k => per[k].gap));
  const separated = sepM > touchM, overlapping = sepM < -touchM, contact = !separated && !overlapping;
  const touching = contact ? axes.filter(k => Math.abs(per[k].gap) <= touchM).map(k => per[k].side) : [];
  const inside = [0, 1, 2].every(i => lo[i] >= b.min[i] - 1e-3 && hi[i] <= b.max[i] + 1e-3);
  // Both the SAT separation and the per-axis gaps of a's extent in b's frame are lower bounds on the true distance.
  const axisGap = Math.hypot(...axes.map(k => Math.max(0, per[k].gap)));
  const distance = sepM > 0 ? Math.max(sepM, axisGap) : 0;
  return { axes: per, separated, contact, overlapping, touching, inside,
    separationM: Number(sepM.toFixed(3)), penetrationM: sepM < 0 ? Number((-sepM).toFixed(3)) : 0, separatingAxis: sepM > 0 ? sepAxis : null, ...(contact && sepAxis ? { contactAxis: sepAxis } : {}),
    distanceM: Number(distance.toFixed(3)), frame: 'b' };
}

// The screen box [x0, y0, x1, y1] (0..1, clamped) of world corners seen from cam with a camera model { right, forward,
// up, hfov, vfov } (degrees): the box's 12 edges are clipped against a near plane 5 cm ahead, so corners behind the
// camera or off the frame still bound the part in view. null when no part of the box is in front of the camera.
export function modelScreenBox(corners, cam, m, near = 0.05) {
  const tx = Math.tan(m.hfov * D2R / 2), ty = Math.tan(m.vfov * D2R / 2);
  const rel = corners.map(c => { const d = sub(c, cam); return [dot(d, m.right), dot(d, m.forward), dot(d, m.up)]; });
  const pts = [];
  const proj = p => pts.push([0.5 + 0.5 * p[0] / (p[1] * tx), 0.5 - 0.5 * p[2] / (p[1] * ty)]);
  for (let i = 0; i < 8; i++) for (const bit of [1, 2, 4]) {
    if (i & bit) continue;
    const a = rel[i], b = rel[i | bit];
    if (a[1] < near && b[1] < near) continue;
    if (a[1] >= near) proj(a);
    if (b[1] >= near) proj(b);
    if ((a[1] < near) !== (b[1] < near)) { const t = (near - a[1]) / (b[1] - a[1]); proj(a.map((v, k) => v + t * (b[k] - v))); }
  }
  if (!pts.length) return null;
  const cl = v => Math.min(1, Math.max(0, v));
  const box = [cl(Math.min(...pts.map(p => p[0]))), cl(Math.min(...pts.map(p => p[1]))), cl(Math.max(...pts.map(p => p[0]))), cl(Math.max(...pts.map(p => p[1])))];
  return box[2] > box[0] && box[3] > box[1] ? box : null;
}

// Bone names worth asking for, per kind (the names the game's scripts look up).
export const POINT_NAMES = {
  vehicle: ['chassis', 'bodyshell', 'door_dside_f', 'door_pside_f', 'door_dside_r', 'door_pside_r', 'window_lf', 'window_rf', 'window_lr', 'window_rr', 'windscreen', 'windscreen_r',
    'wheel_lf', 'wheel_rf', 'wheel_lr', 'wheel_rr', 'seat_dside_f', 'seat_pside_f', 'seat_dside_r', 'seat_pside_r', 'bonnet', 'boot', 'steeringwheel', 'exhaust', 'headlight_l', 'headlight_r', 'taillight_l', 'taillight_r', 'roof'],
  ped: ['skel_head', 'skel_neck_1', 'skel_spine3', 'skel_pelvis', 'skel_l_hand', 'skel_r_hand', 'ph_l_hand', 'ph_r_hand', 'skel_l_foot', 'skel_r_foot', 'skel_l_upperarm', 'skel_r_upperarm', 'skel_l_calf', 'skel_r_calf', 'facial_facialroot'],
  object: [],
};

export const api = [{
  name: 'spatial.box', sig: 'await spatial.box(entity)',
  returns: '{ model, min, max, size: [w, l, h], centre, pivot, pivotFromCentre, corners: [8 x [x,y,z]], frame: { pos, rot, right, forward, up } }',
  tags: ['dimensions', 'bounds', 'bounding box', 'size', 'obb', 'corners', 'pivot', 'spatial', 'how big'],
  summary: 'An entity\'s model box in one request: GET_MODEL_DIMENSIONS (min/max in the model\'s own frame: +X right, +Y front, +Z up), the entity\'s position and rotation, and from them the 8 world corners (bottom face first), the world centre, size in metres (width along X, length along Y, height along Z) and the pivot (the entity position) as an offset from the box centre in the model frame (a ped\'s pivot sits near its middle; a prop\'s often at its base).',
  example: 'const car = (await world.vehicles(30))[0]; return await spatial.box(car)',
}, {
  name: 'spatial.axes', sig: 'await spatial.axes(entity)  |  spatial.toWorld(frame, [x,y,z])  |  spatial.toLocal(frame, [x,y,z])',
  returns: '{ pos, rot, right, forward, up, toWorld(local), toLocal(world) }',
  tags: ['axes', 'matrix', 'orientation', 'local', 'world', 'frame', 'forward vector', 'spatial'],
  summary: 'The entity\'s frame from GET_ENTITY_COORDS and GET_ENTITY_ROTATION (order 2, one request): right (+X), forward (+Y), up (+Z) unit vectors and its position, with toWorld([x,y,z]) (metres along right, forward, up from the pivot) and toLocal(worldPoint). This build has no GET_ENTITY_MATRIX; the axes come from the rotation.',
  example: 'const f = await spatial.axes(me); return { ahead2m: f.toWorld([0, 2, 0]), forward: f.forward }',
}, {
  name: 'spatial.points', sig: 'await spatial.points(entity, names?)',
  returns: '{ kind, points: { name: [x,y,z] }, local: { name: [x,y,z] }, missing: [names] }',
  tags: ['bones', 'attachment points', 'door', 'wheel', 'seat', 'window', 'head', 'hand', 'foot', 'spatial'],
  summary: 'Named attachment points: for a vehicle its doors, windows, wheels, seats, lights, bonnet and boot; for a ped head, neck, spine, pelvis, hands, feet. Read through entity.bones (GET_ENTITY_BONE_INDEX_BY_NAME + world position, one request); bones the model lacks are listed in missing, not returned. local gives each in the entity frame (metres right, forward, up). names overrides the list.',
  example: 'const car = (await world.vehicles(30))[0]; const p = await spatial.points(car); return { wheels: Object.keys(p.points).filter(n => n.startsWith("wheel")), missing: p.missing.length }',
}, {
  name: 'spatial.regions', sig: 'await spatial.regions(entity)',
  returns: '{ available: false, why, instead, box }',
  tags: ['material regions', 'material bounds', 'spatial', 'paint area'],
  summary: 'Per-material regions are not available: neither the addon nor entity.materials() exposes geometry per shader (materials gives shaders, textures and parameters, no bounds). The answer says so, points to entity.materials() and spatial.points (bones as region anchors), and returns the whole box.',
  example: 'return await spatial.regions(me)',
}, {
  name: 'spatial.view', sig: 'await spatial.view({ camera }?)',
  returns: '{ source: "projected"|"scripted", pos, forward, heading?, pitch?, rot?, fovEstimate: { horizontal?, vertical }, rendering? }',
  tags: ['camera', 'view direction', 'where the camera looks', 'forward', 'fov', 'spatial'],
  summary: 'Where the rendered camera really looks. GET_FINAL_RENDERED_CAM_ROT and GET_GAMEPLAY_CAM_ROT return the player\'s heading on this build, so the view is recovered by projecting a ring of 36 points 10 m around GET_FINAL_RENDERED_CAM_COORD (one batch) with GET_SCREEN_COORD_FROM_WORLD_COORD: the heading is where the projections cross x = 0.5, the pitch from the y there, the horizontal fov from how far off-centre the others land (assumes 16:9; overestimated by about 1/cos(pitch) when pitched). With camera (a scripted cam handle) it reads that camera instead: GET_CAM_COORD, GET_CAM_ROT, GET_CAM_FOV and IS_CAM_RENDERING.',
  example: 'return await spatial.view()',
}, {
  name: 'spatial.inShot', sig: 'await spatial.inShot(entities, { occlusion = true, camera } = {})',
  returns: '[{ entity, onScreen, centreOnScreen, cornersVisible (0..1), screenBox: [x0,y0,x1,y1] (0..1, clamped), coverage (fraction of the screen), occluded (true/false, null when the probe did not complete), occludedBy?, distanceM, partial?, screenBoxFrom?, coverageLowerBound?, cameraInside?, warning? }], camera: { pos } or spatial.view({ camera })',
  tags: ['in shot', 'on screen', 'visible', 'framing', 'camera', 'occluded', 'line of sight', 'spatial'],
  summary: 'Whether each entity is in shot from the rendered camera (scripted or gameplay: GET_FINAL_RENDERED_CAM_COORD): the box\'s 8 corners and centre projected with GET_SCREEN_COORD_FROM_WORLD_COORD, IS_ENTITY_ON_SCREEN, the screen box of the visible corners and the screen fraction it covers, and occluded: a line-of-sight probe from the camera to the box centre (world, vehicles, peds and objects, so props block) that hits something other than the target first; occludedBy is the handle it hit, or "world". When that first probe stops on the player (a third-person camera looking past the player) a second probe that excludes the player decides. A probe that did not start or whose result is not ready gives occluded: null (unknown), never a false clear. Two requests: the boxes and camera, then every projection and probe in one batch. GET_FINAL_RENDERED_CAM_ROT (and GET_GAMEPLAY_CAM_ROT) read the player\'s heading on this build, not where the camera looks, so do not build view directions from them (spatial.view() recovers the real one from projections); the projection native itself is right. With camera (a scripted cam handle) distance and occlusion are measured from it and camera is its spatial.view; corners outside the frame are clamped into the screen box where the native writes them, and partial marks a subject only partly framed. For a partly framed subject (close-ups, corners off the frame or behind the camera) the screen box and coverage come from a camera model instead (screenBoxFrom: "camera model"): the 12 edges of the box clipped against the near plane and projected with the camera axes and fov (spatial.view: one extra request for the gameplay camera, the fov estimate is approximate), so a subject filling the frame reads coverage near 1, not 0; where no camera model is available coverageLowerBound marks the coverage as a lower bound. spatial.modelScreenBox(corners, camPos, { right, forward, up, hfov, vfov }) is that maths on its own. With the camera inside an entity\'s box (the player under a head camera) no corner projects: cameraInside is set and onScreen is the answer.',
  example: 'const car = (await world.vehicles(30))[0]; return await spatial.inShot([car, me])',
}, {
  name: 'spatial.relation', sig: 'await spatial.relation(a, b, { touchM = 0.05 })  |  spatial.relationOf(boxA, boxB)',
  returns: '{ axes: { x|y|z: { gap, overlap, penetration, side } }, separated, contact, overlapping, touching: [faces of b], inside, separationM, penetrationM, separatingAxis, contactAxis?, distanceM }',
  tags: ['gap', 'overlap', 'contact', 'touching', 'inside', 'relation', 'between', 'penetration', 'separating axis', 'obb', 'spatial'],
  summary: 'How a sits against b. separated, contact and overlapping come from a full oriented-box separating-axis test (the 3 face normals of each box and the 9 edge cross products), so turned boxes are exact: separationM is the separation along the best separating axis (> 0 apart by at least that, named in separatingAxis, e.g. "a.x" or "a.x×b.z"; within touchM of 0 is contact, with contactAxis), penetrationM the smallest push that parts interpenetrating boxes. Per axis of b (axes.x|y|z): gap (a\'s extent against b\'s along that axis, negative = push-out through the nearer face, also as penetration), overlap (the length the two extents actually share: a 0.2 m box inside a 2 m box overlaps 0.2) and side (which side of b a\'s centre is on: left/right, back/front, bottom/top). touching lists the faces of b that a rests against (empty for an edge or corner contact), inside says a lies wholly within b, distanceM is a lower bound on the gap. Both boxes are read in one request.',
  example: 'const car = (await world.vehicles(30))[0]; return await spatial.relation(me, car)',
}];

export function install({ globals, GtaError }) {
  const native = { batch: (...a) => globals.native.batch(...a) };
  const vec = b => [b.floats[0], b.floats[1], b.floats[2]];
  const asList = x => (Array.isArray(x) ? x : [x]);
  const need = e => { if (!e || typeof e !== 'object' || !e.handle) throw new GtaError('spatial needs an entity (an Entity, Ped or Vehicle).'); return e; };
  // Box calls for one entity: 6 results.
  const boxCalls = (e, k) => [['GET_ENTITY_MODEL', e], { name: 'GET_MODEL_DIMENSIONS', args: [`$${k + 1}`, { buf: 32 }, { buf: 32 }] },
    ['GET_ENTITY_COORDS', e, false], ['GET_ENTITY_ROTATION', e, 2], ['GET_ENTITY_TYPE', e], ['DOES_ENTITY_EXIST', e]];
  const boxOf = (e, r) => {
    const [model, dim, pos, rot, type, exists] = r;
    if (!exists) throw new GtaError(`${e.handle} does not exist.`);
    if (!dim || !dim.bufs) throw new GtaError(`GET_MODEL_DIMENSIONS gave nothing for ${e.handle}.`);
    const min = vec(dim.bufs[0]), max = vec(dim.bufs[1]);
    const frame = { pos, rot, ...axesFromRotation(rot) };
    const mid = mul(add(min, max), 0.5);
    const corners = obbCorners(frame, min, max);
    return { entity: e, model: typeof model === 'number' ? '0x' + (model >>> 0).toString(16).toUpperCase() : model,
      kind: ({ 1: 'ped', 2: 'vehicle', 3: 'object' })[type] || 'entity', min: r3(min), max: r3(max), size: r3(sub(max, min)),
      centre: r3(toWorld(frame, mid)), pivot: r3(pos), pivotFromCentre: r3(mul(mid, -1)), corners: corners.map(r3), frame };
  };
  const boxes = async list => {
    const calls = []; list.forEach((e, i) => calls.push(...boxCalls(need(e), i * 6)));
    const r = await native.batch(calls);
    return list.map((e, i) => boxOf(e, r.slice(i * 6, i * 6 + 6)));
  };
  const withFns = f => ({ ...f, toWorld: l => r3(toWorld(f, l)), toLocal: w => r3(toLocal(f, w)) });
  const spatial = {
    box: async e => (await boxes([e]))[0],
    axes: async e => {
      need(e);
      const [pos, rot] = await native.batch([['GET_ENTITY_COORDS', e, false], ['GET_ENTITY_ROTATION', e, 2]]);
      return withFns({ pos, rot, ...axesFromRotation(rot) });
    },
    points: async (e, names) => {
      const [b] = await boxes([e]);
      const list = names || POINT_NAMES[b.kind] || [];
      const v = list.length ? await e.bones(list) : { bones: [], missing: [] };
      const points = {}, local = {};
      for (const x of v.bones) { points[x.name] = r3(x.pos); local[x.name] = r3(toLocal(b.frame, x.pos)); }
      return { kind: b.kind, points, local, missing: v.missing || list.filter(n => !(n in points)) };
    },
    regions: async e => ({ available: false, why: 'No per-material geometry is exposed: entity.materials() reads shaders, textures and parameters but no bounds per material.',
      instead: 'entity.materials() for what each material is; spatial.points() for bones to anchor regions on; spatial.box() for the whole extent.', box: await spatial.box(e) }),
    view: async ({ camera } = {}) => {
      if (camera !== undefined && camera !== null) {
        const c = typeof camera === 'object' ? (camera.handle ?? camera.id) : camera;
        const [on, pos, rot, fov] = await native.batch([['IS_CAM_RENDERING', c], ['GET_CAM_COORD', c], ['GET_CAM_ROT', c, 2], ['GET_CAM_FOV', c]]);
        const fwd = axesFromRotation(rot).forward;
        return { source: 'scripted', camera: c, rendering: !!on, pos: r3(pos), rot: r3(rot), forward: r3(fwd), fovEstimate: { vertical: Number(Number(fov).toFixed(2)) } };
      }
      const [pos] = await native.batch([['GET_FINAL_RENDERED_CAM_COORD']]);
      const N = 36, R = 10, hs = Array.from({ length: N }, (_, i) => i * 360 / N);
      const pts = hs.map(h => add(pos, [-Math.sin(h * D2R) * R, Math.cos(h * D2R) * R, 0]));
      const r = await native.batch(pts.map(p => ({ name: 'GET_SCREEN_COORD_FROM_WORLD_COORD', args: [p, { buf: 8 }, { buf: 8 }] })));
      const ok = hs.map((h, i) => { const x = r[i]; return x && (x.value ?? x) && x.bufs ? { h, x: x.bufs[0].floats[0], y: x.bufs[1].floats[0] } : null; });
      let heading = null, yAt = null;
      for (let i = 0; i < N && heading === null; i++) {
        const a = ok[i], b = ok[(i + 1) % N];
        if (!a || !b || (a.x - 0.5) * (b.x - 0.5) > 0 || a.x === b.x) continue;
        const t = (0.5 - a.x) / (b.x - a.x);
        heading = (a.h + t * 360 / N) % 360; yAt = a.y + t * (b.y - a.y);
      }
      const seen = ok.filter(Boolean);
      if (heading === null) return { source: 'projected', pos: r3(pos), forward: null, fovEstimate: null, projected: seen.length,
        warning: seen.length ? 'No pair of ring points straddles the screen centre (camera pitched steeply?)' : 'No ring point projects on screen' };
      // Horizontal fov from how far off-centre the ring points land: x - 0.5 = -0.5 tan(d) / tan(hfov/2).
      const ests = seen.map(p => { let d = ((p.h - heading + 540) % 360) - 180; return { d, dx: p.x - 0.5 }; })
        .filter(e => Math.abs(e.d) > 2 && Math.abs(e.d) < 70 && Math.abs(e.dx) > 0.03)
        .map(e => Math.atan(-0.5 * Math.tan(e.d * D2R) / e.dx) * 2 / D2R).filter(f => f > 5 && f < 170);
      const hfov = ests.length ? ests.reduce((s, x) => s + x, 0) / ests.length : null;
      const vfov = hfov ? 2 * Math.atan(Math.tan(hfov * D2R / 2) * 9 / 16) / D2R : 50;
      // The horizontal point straight ahead lands below centre when the camera pitches up: y - 0.5 = 0.5 tan(pitch) / tan(vfov/2).
      const pitch = Math.atan((yAt - 0.5) * 2 * Math.tan(vfov * D2R / 2)) / D2R;
      const forward = axesFromRotation([pitch, 0, heading]).forward;
      return { source: 'projected', pos: r3(pos), heading: Number(heading.toFixed(2)), pitch: Number(pitch.toFixed(2)), forward: r3(forward),
        fovEstimate: hfov ? { horizontal: Number(hfov.toFixed(1)), vertical: Number(vfov.toFixed(1)), assumes: '16:9' } : null, projected: seen.length };
    },
    inShot: async (entities, { occlusion = true, camera } = {}) => {
      const list = asList(entities);
      const bx = await boxes(list);
      const view = camera !== undefined && camera !== null ? await spatial.view({ camera }) : null;
      const cam = view ? view.pos : (await native.batch([['GET_FINAL_RENDERED_CAM_COORD']]))[0];
      // Probe flags: world | vehicles | peds | objects (1 | 2 | 4 | 16 in GTA V numbering) so props count as blockers.
      // Two probes per entity: one excluding the target (what is in the way), one excluding the player, read only when
      // the first stops on the player (a third-person camera looks past the player at most targets).
      const PROBE_FLAGS = 1 | 2 | 4 | 16;
      const calls = [['PLAYER_PED_ID']];
      const probe = (to, exclude) => {
        calls.push({ name: 'START_EXPENSIVE_SYNCHRONOUS_SHAPE_TEST_LOS_PROBE', args: [cam, to, PROBE_FLAGS, exclude, 7] });
        calls.push({ name: 'GET_SHAPE_TEST_RESULT', args: [`$${calls.length}`, { buf: 8 }, { buf: 80 }, { buf: 80 }, { buf: 80 }, false] });
      };
      bx.forEach(b => {
        for (const p of [...b.corners, b.centre]) calls.push({ name: 'GET_SCREEN_COORD_FROM_WORLD_COORD', args: [p, { buf: 8 }, { buf: 8 }] });
        calls.push(['IS_ENTITY_ON_SCREEN', b.entity]);
        if (occlusion) {
          probe(b.centre, b.entity); probe(b.centre, '$1');
        }
      });
      const r = await native.batch(calls);
      const per = 9 + 1 + (occlusion ? 4 : 0);
      const cellsOfHandle = h => { const m = /^(0x[0-9a-f]+):(0x[0-9a-f]+)$/i.exec(String(h && typeof h === 'object' ? h.handle : h)); return m ? [BigInt(m[1]), BigInt(m[2])] : null; };
      const sameEntity = (a, b) => !!(a && b && a[0] === b[0] && a[1] === b[1]);
      const player = cellsOfHandle(r[0]);
      // A shape test result: null unless the probe started (non-zero handle) and its result is ready (2); else what it hit.
      const readProbe = (start, t) => {
        if (!start || !t || t.value !== 2 || !t.bufs || !t.bufs[0]) return null;
        const hit = Number(BigInt(t.bufs[0].cells[0] || '0x0') & 0xFFn) !== 0;
        const ec = t.bufs[3] && t.bufs[3].cells ? t.bufs[3].cells : [];
        const ent = ec.length >= 2 ? [BigInt(ec[0] || '0x0'), BigInt(ec[1] || '0x0')] : null;
        const none = !ent || (ent[0] === 0n && ent[1] === 0n);
        return { hit, known: !!ent, entity: none ? null : ent, handle: none ? null : ec.slice(0, 2).join(':') };
      };
      const rows = bx.map((b, i) => {
        const s = r.slice(1 + i * per, 1 + i * per + per);
        const proj = s.slice(0, 9).map(x => ({ ok: !!(x && (x.value ?? x)), xy: x && x.bufs ? [x.bufs[0].floats[0], x.bufs[1].floats[0]] : null }));
        // Corners outside the frame: the native answers false but may still write their coordinates; clamp those into the box.
        const vis = proj.slice(0, 8).filter(p => p.ok && p.xy);
        const outside = proj.slice(0, 8).filter(p => !p.ok && p.xy && (p.xy[0] !== 0 || p.xy[1] !== 0) && Math.abs(p.xy[0]) < 1e3 && Math.abs(p.xy[1]) < 1e3);
        const boxPts = vis.length ? [...vis, ...outside] : [];
        const xs = boxPts.map(p => Math.min(1, Math.max(0, p.xy[0]))), ys = boxPts.map(p => Math.min(1, Math.max(0, p.xy[1])));
        const screenBox = boxPts.length ? [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(x => Number(x.toFixed(3))) : null;
        const cl = toLocal(b.frame, cam), camInside = cl.every((v, k) => v >= b.min[k] - 0.05 && v <= b.max[k] + 0.05);
        let occluded = null, occludedBy;
        if (occlusion) {
          const target = cellsOfHandle(b.entity), isPlayer = sameEntity(target, player);
          const first = readProbe(s[10], s[11]);
          if (first) {
            if (!first.hit) occluded = false;
            else if (!isPlayer && sameEntity(first.entity, player)) {
              // The player is in the way: look again past the player; reaching the target itself means clear.
              const second = readProbe(s[12], s[13]);
              if (second) { occluded = second.hit && !sameEntity(second.entity, target); if (occluded) occludedBy = second.handle || (second.known ? 'world' : undefined); }
            } else { occluded = true; occludedBy = first.handle || (first.known ? 'world' : undefined); }
          }
        }
        return { entity: b.entity, onScreen: !!s[9], centreOnScreen: proj[8].ok, cornersVisible: vis.length / 8, screenBox,
          coverage: screenBox ? Number(((screenBox[2] - screenBox[0]) * (screenBox[3] - screenBox[1])).toFixed(4)) : 0,
          occluded, ...(occludedBy ? { occludedBy } : {}), distanceM: Number(Math.hypot(...sub(b.centre, cam)).toFixed(2)),
          ...(camInside ? { cameraInside: true } : {}),
          ...(s[9] && vis.length < 8 ? { partial: true } : {}),
          ...(view && !view.rendering ? { cameraWarning: 'The camera passed is not rendering: projections and onScreen are from the rendered camera, distance and occlusion from the one passed' } : {}),
          ...(!proj.some(p => p.ok) && s[9] ? { warning: camInside
            ? 'The camera is inside this box (e.g. a first-person or head camera on the player), so no corner is in front of it and there is no screen box; onScreen comes from IS_ENTITY_ON_SCREEN'
            : 'No corner or centre projects in front of the camera although IS_ENTITY_ON_SCREEN says on screen: trust onScreen, not the screen box' } : {}),
          _b: b };
      });
      // Close-ups: a subject on screen with corners off the frame (or behind the camera) gets its screen box from a camera
      // model instead: the box's 12 edges clipped against the near plane, projected with the camera axes and fov, clamped.
      const needModel = rows.filter(x => x.onScreen && x.partial && !x.cameraInside);
      if (needModel.length) {
        let m = null;
        try {
          if (view && view.rot && view.fovEstimate && view.fovEstimate.vertical) {
            const v = view.fovEstimate.vertical, ax = axesFromRotation(view.rot);
            m = { ...ax, vfov: v, hfov: 2 * Math.atan(Math.tan(v * D2R / 2) * 16 / 9) / D2R };
          } else if (!view) {
            const pv = await spatial.view();
            if (pv.forward && pv.fovEstimate) m = { ...axesFromRotation([pv.pitch, 0, pv.heading]), vfov: pv.fovEstimate.vertical, hfov: pv.fovEstimate.horizontal };
          }
        } catch { m = null; }
        for (const x of needModel) {
          const sb = m ? modelScreenBox(x._b.corners, cam, m) : null;
          if (sb) {
            const area = (sb[2] - sb[0]) * (sb[3] - sb[1]);
            if (!x.screenBox || area >= x.coverage) { x.screenBox = sb.map(v => Number(v.toFixed(3))); x.coverage = Number(area.toFixed(4)); x.screenBoxFrom = 'camera model'; }
          } else x.coverageLowerBound = true;
        }
      }
      for (const x of rows) delete x._b;
      rows.camera = view || { pos: r3(cam) };
      return rows;
    },
    relation: async (a, b, opts) => { const [A, B] = await boxes([a, b]); return relationOf(A, B, opts); },
    relationOf, modelScreenBox, toWorld, toLocal, obbCorners, axesFromRotation,
  };
  return { globals: { spatial } };
}

export const checks = [{
  name: 'camera estimate and whole-model fallback are explicit', in: ['sim'],
  code: `const view = await spatial.view();
    const r = await spatial.regions(me);
    log(view, r.box.size);
    return view.pos.every(Number.isFinite) && (view.forward ? view.forward.every(Number.isFinite) : !!view.warning)
      && !r.available && !!r.why && r.box.corners.length === 8;`,
}, {
  name: 'spatial helpers and a bad entity fail cleanly',
  code: 'const f = { pos: [10, 0, 0], ...spatial.axesFromRotation([0, 0, 90]) }; const w = spatial.toWorld(f, [0, 1, 0]); const back = spatial.toLocal(f, w); const A = { corners: spatial.obbCorners({ pos: [0,0,0], ...spatial.axesFromRotation([0,0,0]) }, [-1,-1,0], [1,1,1]) }; const B = { frame: { pos: [2,0,0], ...spatial.axesFromRotation([0,0,0]) }, min: [-1,-1,0], max: [1,1,1] }; const rel = spatial.relationOf(A, B); let why = ""; try { await spatial.box(null) } catch (e) { why = e.message } log(w, back, rel.touching, why); return Math.abs(w[0] - 9) < 1e-6 && Math.abs(back[1] - 1) < 1e-6 && rel.contact && rel.touching.includes("left") && /needs an entity/.test(why)',
}, {
  name: 'relationOf is a true oriented-box test: a box turned 45 degrees off a corner is apart, then touching, and a small box inside overlaps by its own size',
  code: 'const F = (pos, rz) => ({ pos, ...spatial.axesFromRotation([0, 0, rz]) }); const B = { frame: F([0, 0, 0], 0), min: [-1, -1, 0], max: [1, 1, 1] }; const box = (pos, rz) => ({ corners: spatial.obbCorners(F(pos, rz), [-1, -1, 0], [1, 1, 1]) }); const apart = spatial.relationOf(box([2.2, 2.2, 0], 45), B); const touch = spatial.relationOf(box([1 + Math.SQRT1_2, 1 + Math.SQRT1_2, 0], 45), B); const small = spatial.relationOf({ corners: spatial.obbCorners(F([0, 0, 0.4], 0), [-0.1, -0.1, 0], [0.1, 0.1, 0.2]) }, B); const turned = spatial.relationOf(box([0, 2.2, 0], 30), B); log(apart.separationM, apart.separatingAxis, touch.separationM, small.axes.x, small.penetrationM, turned.separationM); return apart.separated && !apart.contact && Math.abs(apart.separationM - 0.697) < 0.01 && apart.axes.x.gap < 0 && touch.contact && !touch.separated && !touch.overlapping && small.overlapping && small.inside && small.axes.x.overlap === 0.2 && small.axes.x.penetration === 1.1 && Math.abs(small.penetrationM - 0.6) < 1e-6 && turned.overlapping',
}, {
  name: 'modelScreenBox clips a close-up against the near plane: a box filling the frame covers it, a far one is small, one behind the camera is gone',
  code: 'const m = { ...spatial.axesFromRotation([0, 0, 0]), hfov: 60, vfov: 2 * Math.atan(Math.tan(Math.PI / 6) * 9 / 16) * 180 / Math.PI }; const F = p => ({ pos: p, ...spatial.axesFromRotation([0, 0, 0]) }); const close = spatial.modelScreenBox(spatial.obbCorners(F([0, 1.5, -1]), [-1, -1, 0], [1, 1, 2]), [0, 0, 0], m); const far = spatial.modelScreenBox(spatial.obbCorners(F([0, 20, -0.5]), [-0.5, -0.5, 0], [0.5, 0.5, 1]), [0, 0, 0], m); const straddle = spatial.modelScreenBox(spatial.obbCorners(F([0, 0, -1]), [-1, -1, 0], [1, 3, 0.5]), [0, 0, 0], m); const gone = spatial.modelScreenBox(spatial.obbCorners(F([0, -10, 0]), [-1, -1, 0], [1, 1, 1]), [0, 0, 0], m); log(close, far, straddle, gone); return close.join() === "0,0,1,1" && Math.abs(far[2] - far[0] - 0.0433) < 0.002 && straddle[1] > 0.5 && straddle[3] === 1 && gone === null',
}, {
  name: 'the player box, frame, points, relation and shot are read from the game', in: ['game'],
  code: 'const b = await spatial.box(me); const f = await spatial.axes(me); const p = await spatial.points(me); const rel = await spatial.relation(me, me); const [s] = await spatial.inShot([me]); log(b.size, Object.keys(p.points).length, rel.inside, s); return b.size[2] > 1 && b.size[2] < 2.5 && Math.abs(Math.hypot(...f.forward) - 1) < 1e-3 && "skel_head" in p.points && rel.inside && typeof s.onScreen === "boolean"',
}, {
  name: 'a scripted camera 4 m in front of the player sees it, and its straight-ahead point projects at the centre', in: ['game'],
  code: 'const f = await spatial.axes(me); const head = f.toWorld([0, 0, 0.6]), cp = f.toWorld([0, 4, 0.6]); const h = Math.atan2(-(head[0] - cp[0]), head[1] - cp[1]) * 180 / Math.PI; const [cam] = await native.batch([["CREATE_CAM_WITH_PARAMS", "DEFAULT_SCRIPTED_CAMERA", cp, [0, 0, h], 50, true, 2]]); let ok = false; try { await native.batch([["SET_CAM_ACTIVE", cam, true], ["RENDER_SCRIPT_CAMS", true, false, 0, true, false, 0]]); await sleep(400); const [s] = await spatial.inShot([me], { camera: cam }); const v = await spatial.view(); const vs = await spatial.view({ camera: cam }); const ahead = vs.forward.map((x, k) => cp[k] + x * 10); const [p] = await native.batch([{ name: "GET_SCREEN_COORD_FROM_WORLD_COORD", args: [ahead, { buf: 8 }, { buf: 8 }] }]); const xy = [p.bufs[0].floats[0], p.bufs[1].floats[0]]; log(s.onScreen, s.coverage, v.heading, h, xy); ok = s.onScreen && s.coverage > 0 && Math.abs(xy[0] - 0.5) < 0.05 && Math.abs(xy[1] - 0.5) < 0.05 && v.forward && Math.abs(((v.heading - h + 540) % 360) - 180) < 10 } finally { await native.batch([["RENDER_SCRIPT_CAMS", false, false, 0, true, false, 0], ["DESTROY_CAM", cam, false]]) } return ok',
}];
