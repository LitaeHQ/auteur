// Spatial readback: an entity's box, axes, attachment points and whether it is in shot, each read in one request,
// plus plain helpers (obb corners, local/world frames, box relations) that placement.mjs imports.

const D2R = Math.PI / 180;
const r3 = v => v.map(x => Number(x.toFixed(3)));
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// GET_MODEL_DIMENSIONS is shared by every instance. Never infer a live scale from
// the model (or e.scale, which is a setter). A descriptor is an explicit estimate.
export function boxSubject(value) {
  if (!value || typeof value !== 'object' || value.handle || !Object.hasOwn(value, 'entity')) return { entity: value };
  if (Object.keys(value).some(k => k !== 'entity' && k !== 'scale') ||
      !Number.isFinite(value.scale) || value.scale <= 0 || value.scale >= 2)
    throw Error('A scaled subject expects { entity: prop, scale } with a numeric scale above 0 and below 2.');
  return { entity: value.entity, scale: value.scale };
}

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
    ...(a.scaleSource || b.scaleSource ? { suppliedScales: { a: a.scale ?? null, b: b.scale ?? null } } : {}),
    separationM: Number(sepM.toFixed(3)), penetrationM: sepM < 0 ? Number((-sepM).toFixed(3)) : 0, separatingAxis: sepM > 0 ? sepAxis : null, ...(contact && sepAxis ? { contactAxis: sepAxis } : {}),
    distanceM: Number(distance.toFixed(3)), frame: 'b' };
}

// In front of a pinhole camera the projection of a convex solid is the convex hull of its projected vertices.
// Clamping just the hull's bounding rectangle can invent a visible patch beyond a corner of the viewport.
const turn = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
function hull(points) {
  const sorted = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  function half(list) {
    const h = [];
    for (const p of list) {
      while (h.length >= 2 && turn(h.at(-2), h.at(-1), p) <= 0) h.pop();
      h.push(p);
    }
    h.pop(); // shared endpoint with the other half
    return h;
  }
  return [...half(sorted), ...half(sorted.reverse())];
}

function screenFootprint(points) {
  if (points.length < 3 || !points.every(p => p.every(Number.isFinite))) return null;
  let polygon = hull(points);
  // Clip the polygon, not the individual edges: it may surround the entire frame without a single corner inside.
  for (const axis of [0, 1]) for (const edge of [0, 1]) {
    const inside = p => edge ? p[axis] <= 1 : p[axis] >= 0;
    const out = [];
    let a = polygon.at(-1);
    for (const b of polygon) {
      if (inside(a) !== inside(b) && a[axis] !== edge && b[axis] !== edge) {
        const t = (edge - a[axis]) / (b[axis] - a[axis]);
        const other = a[1 - axis] + t * (b[1 - axis] - a[1 - axis]);
        out.push(axis ? [other, edge] : [edge, other]);
      }
      if (inside(b)) out.push(b);
      a = b;
    }
    if (out.length < 3) return null;
    polygon = out;
  }
  let area = 0;
  for (let i = 2; i < polygon.length; i++) area += turn(polygon[0], polygon[i - 1], polygon[i]) / 2;
  if (!(area > 8 * Number.EPSILON)) return null; // edge or point contact
  const xs = polygon.map(p => p[0]), ys = polygon.map(p => p[1]);
  const screenBox = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  const coverage = (screenBox[2] - screenBox[0]) * (screenBox[3] - screenBox[1]);
  return { screenBox, coverage, silhouetteCoverage: Math.min(area, coverage), polygon };
}

const vec3 = v => Array.isArray(v) && v.length === 3 && [v[0], v[1], v[2]].every(Number.isFinite);
const validFov = v => Number.isFinite(v) && v > 0 && v < 180;
const project = ([x, y, z], tx, ty) => [0.5 + 0.5 * x / (y * tx), 0.5 - 0.5 * z / (y * ty)];
export function modelScreenFootprint(corners, cam, m, near = 0.05) {
  if (!Array.isArray(corners) || corners.length !== 8 || ![...corners].every(vec3) || !vec3(cam)
      || !m || ![m.right, m.forward, m.up].every(vec3) || !validFov(m.hfov) || !validFov(m.vfov)
      || !Number.isFinite(near) || near <= 0) return null;
  const axes = [m.right, m.forward, m.up];
  if (axes.some((a, i) => axes.some((b, j) => Math.abs(dot(a, b) - Number(i === j)) > 0.005))) return null;
  const tx = Math.tan(m.hfov * D2R / 2), ty = Math.tan(m.vfov * D2R / 2);
  const frame = { ...m, pos: cam };
  const rel = corners.map(c => toLocal(frame, c));
  const pts = rel.filter(p => p[1] >= near);
  // A cut through a box adds vertices where its twelve edges meet the near plane. Never divide by a depth behind it.
  for (let i = 0; i < 8; i++) for (const bit of [1, 2, 4]) {
    if (i & bit) continue;
    const a = rel[i], b = rel[i | bit];
    if ((a[1] < near) === (b[1] < near)) continue;
    const t = (near - a[1]) / (b[1] - a[1]);
    pts.push([a[0] + t * (b[0] - a[0]), near, a[2] + t * (b[2] - a[2])]);
  }
  return screenFootprint(pts.map(p => project(p, tx, ty)));
}

export function modelScreenBox(corners, cam, m, near = 0.05) {
  return modelScreenFootprint(corners, cam, m, near)?.screenBox ?? null;
}

// A failed projection can still write arbitrary coordinates (e.g. -1,-1 for a point behind the camera).
function screenPoint(r) {
  const xy = [r?.bufs?.[0]?.floats?.[0], r?.bufs?.[1]?.floats?.[0]];
  return (r?.value === true || r?.value === 1) && xy.every(v => Number.isFinite(v) && v >= 0 && v <= 1) ? xy : null;
}

// A horizontal ring projects to a straight horizon, even with camera roll. Work in units of half the
// screen height (positive up) so the direction of that line really is the roll, not stretched by aspect.
function ringView(pos, projections) {
  const aspect = 16 / 9, n = projections.length, step = 360 / n;
  const points = projections.map(p => p && [(2 * p[0] - 1) * aspect, 1 - 2 * p[1]]);
  const projected = points.filter(Boolean).length;
  const base = { source: 'projected', pos: r3(pos), projected };
  const failed = warning => ({ ...base, forward: null, fovEstimate: null, warning });
  let dx = 0, dy = 0;
  for (let i = 0; i < n; i++) {
    const a = points[i], b = points[(i + 1) % n];
    if (a && b) { dx += a[0] - b[0]; dy += a[1] - b[1]; }
  }
  if (Math.hypot(dx, dy) < 1e-6) return failed(projected ? 'Too few distinct neighbouring projections' : 'No ring point projects on screen');
  const roll = Math.atan2(dy, dx), c = Math.cos(roll), s = Math.sin(roll);
  const level = points.map(p => p && [c * p[0] + s * p[1], -s * p[0] + c * p[1]]);
  // For a heading offset d, unrolled x = -tan(d)/k and y = -sin(pitch)/k, where
  // k = tan(vertical FOV/2) * cos(pitch). Solve the centre crossing and fit k to all samples.
  let heading = null;
  for (let i = 0; i < n; i++) {
    const a = level[i], b = level[(i + 1) % n];
    if (!a || !b || a[0] < 0 || b[0] > 0 || a[0] === b[0]) continue;
    let lo = 0, hi = step;
    for (let j = 0; j < 24; j++) {
      const t = (lo + hi) / 2;
      if (a[0] * Math.tan((step - t) * D2R) > -b[0] * Math.tan(t * D2R)) lo = t;
      else hi = t;
    }
    heading = (i * step + (lo + hi) / 2) % 360;
    break;
  }
  if (heading === null) return failed('No pair of ring points straddles the view heading');
  const seen = level.flatMap((p, i) => p ? [{ x: p[0], y: p[1], d: ((i * step - heading + 540) % 360) - 180 }] : []);
  if (seen.some(p => Math.abs(p.d) >= 90)) return failed('Inconsistent ring projections');
  let xx = 0, xt = 0, y = 0;
  for (const p of seen) { xx += p.x * p.x; xt -= p.x * Math.tan(p.d * D2R); y += p.y / projected; }
  const k = xt / xx;
  if (!(k > 0) || Math.abs(y * k) >= 1 ||
      seen.some(p => Math.abs(p.y - y) > 0.01 || Math.abs(p.x + Math.tan(p.d * D2R) / k) > 0.01))
    return failed('Ring projections do not fit a 16:9 camera');
  const pitch = Math.asin(-y * k), ty = k / Math.cos(pitch);
  const fov = t => Number((2 * Math.atan(t) / D2R).toFixed(1));
  const forward = axesFromRotation([pitch / D2R, roll / D2R, heading]).forward;
  return { ...base, heading: Number(heading.toFixed(2)) % 360, pitch: Number((pitch / D2R).toFixed(2)),
    roll: Number((roll / D2R).toFixed(2)), forward: r3(forward),
    fovEstimate: { horizontal: fov(ty * aspect), vertical: fov(ty), assumes: '16:9' } };
}

// Bone names worth asking for, per kind (the names the game's scripts look up).
export const POINT_NAMES = {
  vehicle: ['chassis', 'bodyshell', 'door_dside_f', 'door_pside_f', 'door_dside_r', 'door_pside_r', 'window_lf', 'window_rf', 'window_lr', 'window_rr', 'windscreen', 'windscreen_r',
    'wheel_lf', 'wheel_rf', 'wheel_lr', 'wheel_rr', 'seat_dside_f', 'seat_pside_f', 'seat_dside_r', 'seat_pside_r', 'bonnet', 'boot', 'steeringwheel', 'exhaust', 'headlight_l', 'headlight_r', 'taillight_l', 'taillight_r', 'roof'],
  ped: ['skel_head', 'skel_neck_1', 'skel_spine3', 'skel_pelvis', 'skel_l_hand', 'skel_r_hand', 'ph_l_hand', 'ph_r_hand', 'skel_l_foot', 'skel_r_foot', 'skel_l_upperarm', 'skel_r_upperarm', 'skel_l_calf', 'skel_r_calf', 'facial_facialroot'],
  object: [],
};

export const api = [{
  name: 'spatial.box', sig: 'await spatial.box(entity, { scale }?)',
  returns: '{ model, min, max, size: [w, l, h], centre, pivot, pivotFromCentre, corners: [8 x [x,y,z]], frame: { pos, rot, right, forward, up }, scale?, scaleSource?: "supplied" }',
  tags: ['dimensions', 'bounds', 'bounding box', 'size', 'obb', 'corners', 'pivot', 'spatial', 'how big', 'scaled prop'],
  summary: 'An entity\'s model box in one request: GET_MODEL_DIMENSIONS (min/max in the model\'s own frame: +X right, +Y front, +Z up), the entity\'s position and rotation, and from them the 8 world corners (bottom face first), the world centre, size in metres (width along X, length along Y, height along Z) and the pivot (the entity position) as an offset from the box centre in the model frame (a ped\'s pivot sits near its middle; a prop\'s often at its base). For an object, optional scale (0 < scale < 2) estimates the box about its pivot without changing the object; use fit.scaleApplied ?? fit.scale after a successful place.fit. Not a current size measurement.',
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
  returns: '{ source: "projected"|"scripted", pos, forward, heading?, pitch?, roll?, rot?, fovEstimate: { horizontal?, vertical }, rendering? }',
  tags: ['camera', 'view direction', 'where the camera looks', 'forward', 'fov', 'spatial'],
  summary: 'Where the rendered camera really looks. GET_FINAL_RENDERED_CAM_ROT and GET_GAMEPLAY_CAM_ROT return the player\'s heading on this build, so the view is recovered by projecting a ring of 36 points 10 m around GET_FINAL_RENDERED_CAM_COORD (one batch) with GET_SCREEN_COORD_FROM_WORLD_COORD: the projected horizon gives roll; its centre crossing and spacing give heading, pitch and field of view (degrees, assumes 16:9). A missing or inconsistent horizon returns a warning and no model. With camera (a scripted cam handle) it reads that camera instead: GET_CAM_COORD, GET_CAM_ROT, GET_CAM_FOV and IS_CAM_RENDERING.',
  example: 'return await spatial.view()',
}, {
  name: 'spatial.modelScreenFootprint', sig: 'spatial.modelScreenFootprint(corners, camPos, { right, forward, up, hfov, vfov }, near = 0.05)  |  spatial.modelScreenBox(corners, camPos, model, near)',
  returns: '{ screenBox: [x0,y0,x1,y1], coverage, silhouetteCoverage, polygon: [[x,y], ...] } or null; modelScreenBox returns only the rectangle or null',
  tags: ['framing', 'screen box', 'field of view', 'silhouette', 'coverage', 'clipping', 'projection', 'spatial'],
  summary: 'Project eight world corners in spatial.box order. Give orthonormal camera axes, both fields of view in degrees and near distance in metres. Clips the solid to the near plane, then its convex silhouette to the viewport. Screen coordinates run from 0 to 1 from the top left. coverage is the rectangle area; silhouetteCoverage is the polygon area. Null for no positive area or invalid projection inputs. Pure box geometry, not mesh pixels or occlusion.',
  example: 'const b = await spatial.box(me); return spatial.modelScreenFootprint(b.corners, spatial.toWorld(b.frame, [0, -4, 0]), { ...b.frame, hfov: 90, vfov: 60 })',
}, {
  name: 'spatial.inShot', sig: 'await spatial.inShot(entities, { occlusion = true, camera } = {})',
  returns: '[{ entity, onScreen, centreOnScreen, cornersVisible (0..1), screenBox: [x0,y0,x1,y1] or null, coverage, silhouetteCoverage, coverageConfidence, occluded (true/false/null), occludedBy?, distanceM, scale?, scaleSource?, partial?, screenBoxFrom?, coverageLowerBound?, cameraInside?, cameraWarning?, warning? }], camera: { pos } or spatial.view({ camera })',
  tags: ['in shot', 'on screen', 'visible', 'framing', 'camera', 'occluded', 'line of sight', 'spatial', 'scaled prop'],
  summary: 'Is it visible from the camera? Compare the onScreen flag (IS_ENTITY_ON_SCREEN), framing and occlusion separately. coverage is the fraction of screen in the enclosing rectangle, silhouetteCoverage the fraction in the clipped convex projection of the model box, not visible mesh pixels. For a scaled prop, pass { entity: prop, scale } instead of the prop (including in a mixed array). This scales the box, centre and probe target about the pivot. scaleSource is supplied: even a directly projected box does not measure scale. coverageConfidence: "projected" for eight valid GET_SCREEN_COORD_FROM_WORLD_COORD corners; "estimated" for a partial view rebuilt by modelScreenFootprint with a rendering camera model (16:9, near 5 cm, gameplay pose and FOV approximate); "lower bound" from only the valid projected samples when no consistent model is available; "unknown" for insufficient data (screenBox null, coverage 0 for compatibility, silhouetteCoverage null). cameraInside flags a camera in or within 5 cm of the box. A non-rendering scripted camera affects distance and occlusion, never projections. occluded tests only the line to the box centre (world, vehicles, peds, objects), skipping the player on a second probe if needed. Unknown or disabled probes give null. occludedBy is the handle hit or "world" when known.',
  example: 'const car = (await world.vehicles(30))[0]; return await spatial.inShot([car, me])',
}, {
  name: 'spatial.relation', sig: 'await spatial.relation(a, b, { touchM = 0.05 })  |  spatial.relationOf(boxA, boxB)',
  returns: '{ axes: { x|y|z: { gap, overlap, penetration, side } }, separated, contact, overlapping, touching: [faces of b], inside, separationM, penetrationM, separatingAxis, contactAxis?, distanceM, suppliedScales? }',
  tags: ['gap', 'overlap', 'contact', 'touching', 'inside', 'relation', 'between', 'penetration', 'separating axis', 'obb', 'spatial'],
  summary: 'How a sits against b. Either object can be { entity: prop, scale } to estimate the relation at that scale (suppliedScales reports the assumptions, null for a plain model). separated, contact and overlapping come from a full oriented-box separating-axis test (the 3 face normals of each box and the 9 edge cross products), so turned boxes are exact: separationM is the separation along the best separating axis (> 0 apart by at least that, named in separatingAxis, e.g. "a.x" or "a.x×b.z"; within touchM of 0 is contact, with contactAxis), penetrationM the smallest push that parts interpenetrating boxes. Per axis of b (axes.x|y|z): gap (a\'s extent against b\'s along that axis, negative = push-out through the nearer face, also as penetration), overlap (the length the two extents actually share: a 0.2 m box inside a 2 m box overlaps 0.2) and side (which side of b a\'s centre is on: left/right, back/front, bottom/top). touching lists the faces of b that a rests against (empty for an edge or corner contact), inside says a lies wholly within b, distanceM is a lower bound on the gap. Both boxes are read in one request.',
  example: 'const car = (await world.vehicles(30))[0]; return await spatial.relation(me, car)',
}];

export function install({ globals, GtaError, s }) {
  // Same units as the timeline adapter: the game reports entity rotations in radians, w8.inc in degrees.
  // Camera rotation is in radians on both; all public spatial angles are degrees.
  const degrees = rot => rot.map(v => v / D2R);
  const entityDegrees = rot => s?.h?.simulator ? rot : degrees(rot);
  const native = { batch: (...a) => globals.native.batch(...a) };
  const vec = b => [b.floats[0], b.floats[1], b.floats[2]];
  const asList = x => (Array.isArray(x) ? x : [x]);
  const need = e => { if (!e || typeof e !== 'object' || !e.handle) throw new GtaError('spatial needs an entity (an Entity, Ped or Vehicle).'); return e; };
  // Box calls for one entity: 6 results.
  const boxCalls = (e, k) => [['GET_ENTITY_MODEL', e], { name: 'GET_MODEL_DIMENSIONS', args: [`$${k + 1}`, { buf: 32 }, { buf: 32 }] },
    ['GET_ENTITY_COORDS', e, false], ['GET_ENTITY_ROTATION', e, 2], ['GET_ENTITY_TYPE', e], ['DOES_ENTITY_EXIST', e]];
  const boxOf = ({ entity: e, scale }, r) => {
    const [model, dim, pos, rawRot, type, exists] = r;
    if (!exists) throw new GtaError(`${e.handle} does not exist.`);
    if (!dim || !dim.bufs) throw new GtaError(`GET_MODEL_DIMENSIONS gave nothing for ${e.handle}.`);
    if (scale !== undefined && type !== 3) throw new GtaError('A scale estimate is only supported for an object, not a ped or vehicle.');
    // Scale in the local frame about the pivot BEFORE rotating and translating;
    // a facade's origin need not be at the centre or even inside its box.
    const min = mul(vec(dim.bufs[0]), scale ?? 1), max = mul(vec(dim.bufs[1]), scale ?? 1);
    const rot = entityDegrees(rawRot), frame = { pos, rot, ...axesFromRotation(rot) };
    const mid = mul(add(min, max), 0.5);
    const corners = obbCorners(frame, min, max);
    return { entity: e, model: typeof model === 'number' ? '0x' + (model >>> 0).toString(16).toUpperCase() : model,
      ...(scale !== undefined ? { scale, scaleSource: 'supplied' } : {}),
      kind: ({ 1: 'ped', 2: 'vehicle', 3: 'object' })[type] || 'entity', min: r3(min), max: r3(max), size: r3(sub(max, min)),
      centre: r3(toWorld(frame, mid)), pivot: r3(pos), pivotFromCentre: r3(mul(mid, -1)), corners: corners.map(r3), frame };
  };
  const boxes = async list => {
    const subjects = Array.from(list, boxSubject);
    const calls = []; subjects.forEach(({ entity }, i) => calls.push(...boxCalls(need(entity), i * 6)));
    const r = await native.batch(calls);
    return subjects.map((subject, i) => boxOf(subject, r.slice(i * 6, i * 6 + 6)));
  };
  const withFns = f => ({ ...f, toWorld: l => r3(toWorld(f, l)), toLocal: w => r3(toLocal(f, w)) });
  const spatial = {
    box: async (e, opts) => {
      if (opts !== undefined && (!opts || typeof opts !== 'object' || Array.isArray(opts) || Object.keys(opts).some(k => k !== 'scale')))
        throw new GtaError('spatial.box expects an entity and optional { scale }.');
      return (await boxes([opts && Object.hasOwn(opts, 'scale') ? { entity: e, scale: opts.scale } : e]))[0];
    },
    axes: async e => {
      need(e);
      const [pos, rawRot] = await native.batch([['GET_ENTITY_COORDS', e, false], ['GET_ENTITY_ROTATION', e, 2]]);
      const rot = entityDegrees(rawRot);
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
        const [on, pos, rawRot, fov] = await native.batch([['IS_CAM_RENDERING', c], ['GET_CAM_COORD', c], ['GET_CAM_ROT', c, 2], ['GET_CAM_FOV', c]]);
        const rot = degrees(rawRot), fwd = axesFromRotation(rot).forward;
        return { source: 'scripted', camera: c, rendering: !!on, pos: r3(pos), rot: r3(rot), forward: r3(fwd), fovEstimate: { vertical: Number(Number(fov).toFixed(2)) } };
      }
      const [pos] = await native.batch([['GET_FINAL_RENDERED_CAM_COORD']]);
      const N = 36, R = 10, hs = Array.from({ length: N }, (_, i) => i * 360 / N);
      const pts = hs.map(h => add(pos, [-Math.sin(h * D2R) * R, Math.cos(h * D2R) * R, 0]));
      const r = await native.batch(pts.map(p => ({ name: 'GET_SCREEN_COORD_FROM_WORLD_COORD', args: [p, { buf: 8 }, { buf: 8 }] })));
      return ringView(pos, r.map(screenPoint));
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
      const projections = bx.map((_, i) => r.slice(1 + i * per, 1 + i * per + 9).map(screenPoint));
      const rows = bx.map((b, i) => {
        const s = r.slice(1 + i * per, 1 + i * per + per);
        const samples = projections[i];
        const visible = samples.slice(0, 8).filter(Boolean).length;
        const partial = visible < 8 && (!!s[9] || visible > 0 || !!samples[8]);
        const footprint = screenFootprint(visible === 8 ? samples.slice(0, 8) : samples.filter(Boolean));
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
        return { entity: b.entity, onScreen: !!s[9], centreOnScreen: !!samples[8], cornersVisible: visible / 8,
          ...(b.scaleSource ? { scale: b.scale, scaleSource: b.scaleSource } : {}),
          screenBox: footprint?.screenBox ?? null, coverage: footprint?.coverage ?? 0,
          silhouetteCoverage: footprint?.silhouetteCoverage ?? null,
          coverageConfidence: footprint ? (partial ? 'lower bound' : 'projected') : 'unknown',
          occluded, ...(occludedBy ? { occludedBy } : {}), distanceM: Number(Math.hypot(...sub(b.centre, cam)).toFixed(2)),
          ...(camInside ? { cameraInside: true } : {}),
          ...(partial ? { partial: true, coverageLowerBound: true } : {}),
          ...(view && !view.rendering ? { cameraWarning: 'The camera passed is not rendering: projections and onScreen are from the rendered camera, distance and occlusion from the one passed' } : {}),
          ...(!footprint && s[9] ? { warning: camInside
            ? 'The camera is in or near the model box; too few points project to measure its area'
            : 'IS_ENTITY_ON_SCREEN says on screen but too few points project to measure an area' } : {}) };
      });
      // Use one model for the batch, never the pose of an inactive scripted camera.
      const needModel = rows.flatMap((x, i) => x.partial && !x.cameraInside && (!view || view.rendering) ? [i] : []);
      if (needModel.length) {
        let m = null;
        if (view && validFov(view.fovEstimate.vertical)) {
          const v = view.fovEstimate.vertical;
          m = { ...axesFromRotation(view.rot), vfov: v, hfov: 2 * Math.atan(Math.tan(v * D2R / 2) * 16 / 9) / D2R };
        } else if (!view) {
          try {
            const pv = await spatial.view();
            if (pv.forward && pv.fovEstimate && Math.hypot(...sub(pv.pos, cam)) <= 0.05)
              m = { ...axesFromRotation([pv.pitch, pv.roll, pv.heading]), vfov: pv.fovEstimate.vertical, hfov: pv.fovEstimate.horizontal };
          } catch { /* No calibration: keep only the projected lower bound. */ }
        }
        if (m) {
          const frame = { pos: cam, ...m };
          const tx = Math.tan(m.hfov * D2R / 2), ty = Math.tan(m.vfov * D2R / 2);
          for (const idx of needModel) {
            const x = rows[idx], b = bx[idx];
            const fp = modelScreenFootprint(b.corners, cam, m);
            // A stale pose or a bad FOV can make a box look much larger. Do not let an estimate override
            // direct observations if it misses a projected point by more than 1% of the frame.
            const agrees = projections[idx].every((p, i) => {
              if (!p) return true;
              const local = toLocal(frame, i === 8 ? b.centre : b.corners[i]);
              if (local[1] < 0.05) return false;
              const [u, v] = project(local, tx, ty);
              return Math.hypot(u - p[0], v - p[1]) <= 0.01;
            });
            if (!fp || !agrees || fp.coverage < x.coverage - 1e-8 || fp.silhouetteCoverage < (x.silhouetteCoverage ?? 0) - 1e-8) continue;
            x.screenBox = fp.screenBox;
            x.coverage = fp.coverage;
            x.silhouetteCoverage = fp.silhouetteCoverage;
            x.coverageConfidence = 'estimated';
            x.screenBoxFrom = 'camera model';
            delete x.coverageLowerBound;
            delete x.warning;
          }
        }
      }
      rows.camera = view || { pos: r3(cam) };
      return rows;
    },
    relation: async (a, b, opts) => { const [A, B] = await boxes([a, b]); return relationOf(A, B, opts); },
    relationOf, modelScreenBox, modelScreenFootprint, toWorld, toLocal, obbCorners, axesFromRotation,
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
  name: 'modelScreenFootprint measures a diamond, not the area of its enclosing square',
  code: `const axes = spatial.axesFromRotation([0, 0, 0]);
    const f = { pos: [0, 2, 0], ...spatial.axesFromRotation([0, 45, 0]) };
    const b = spatial.obbCorners(f, [-0.5, 0, -0.5], [0.5, 1, 0.5]);
    const fp = spatial.modelScreenFootprint(b, [0, 0, 0], { ...axes, hfov: 90, vfov: 90 });
    return fp.polygon.length === 4 && Math.abs(fp.coverage - 0.125) < 1e-8 && Math.abs(fp.silhouetteCoverage - 0.0625) < 1e-8;`,
}, {
  name: 'modelScreenBox clips a close-up against the near plane: a box filling the frame covers it, a far one is small, one behind the camera is gone',
  code: 'const m = { ...spatial.axesFromRotation([0, 0, 0]), hfov: 60, vfov: 2 * Math.atan(Math.tan(Math.PI / 6) * 9 / 16) * 180 / Math.PI }; const F = p => ({ pos: p, ...spatial.axesFromRotation([0, 0, 0]) }); const close = spatial.modelScreenBox(spatial.obbCorners(F([0, 1.5, -1]), [-1, -1, 0], [1, 1, 2]), [0, 0, 0], m); const far = spatial.modelScreenBox(spatial.obbCorners(F([0, 20, -0.5]), [-0.5, -0.5, 0], [0.5, 0.5, 1]), [0, 0, 0], m); const straddle = spatial.modelScreenBox(spatial.obbCorners(F([0, 0, -1]), [-1, -1, 0], [1, 3, 0.5]), [0, 0, 0], m); const gone = spatial.modelScreenBox(spatial.obbCorners(F([0, -10, 0]), [-1, -1, 0], [1, 1, 1]), [0, 0, 0], m); log(close, far, straddle, gone); return close.join() === "0,0,1,1" && Math.abs(far[2] - far[0] - 0.0433) < 0.002 && straddle[1] > 0.5 && straddle[3] === 1 && gone === null',
}, {
  name: 'the player box, frame, points, relation and shot are read from the game', in: ['game'],
  code: 'const b = await spatial.box(me); const f = await spatial.axes(me); const p = await spatial.points(me); const rel = await spatial.relation(me, me); const [s] = await spatial.inShot([me]); log(b.size, Object.keys(p.points).length, rel.inside, s); return b.size[2] > 1 && b.size[2] < 2.5 && Math.abs(Math.hypot(...f.forward) - 1) < 1e-3 && "skel_head" in p.points && rel.inside && typeof s.onScreen === "boolean"',
}, {
  name: 'a scripted camera 4 m in front of the player sees it, and its straight-ahead point projects at the centre', in: ['game'], changes: true,
  code: 'const f = await spatial.axes(me); const head = f.toWorld([0, 0, 0.6]), cp = f.toWorld([0, 4, 0.6]); const h = Math.atan2(-(head[0] - cp[0]), head[1] - cp[1]) * 180 / Math.PI; const [cam] = await native.batch([["CREATE_CAM_WITH_PARAMS", "DEFAULT_SCRIPTED_CAMERA", cp, [0, 0, h * Math.PI / 180], 50, true, 2]]); let ok = false; try { await native.batch([["SET_CAM_ACTIVE", cam, true], ["RENDER_SCRIPT_CAMS", true, false, 0, true, false, 0]]); await sleep(400); const [s] = await spatial.inShot([me], { camera: cam }); const v = await spatial.view(); const vs = await spatial.view({ camera: cam }); const ahead = vs.forward.map((x, k) => cp[k] + x * 10); const [p] = await native.batch([{ name: "GET_SCREEN_COORD_FROM_WORLD_COORD", args: [ahead, { buf: 8 }, { buf: 8 }] }]); const xy = [p.bufs[0].floats[0], p.bufs[1].floats[0]]; log(s.onScreen, s.coverage, v.heading, h, xy); ok = s.onScreen && s.coverage > 0 && Math.abs(xy[0] - 0.5) < 0.05 && Math.abs(xy[1] - 0.5) < 0.05 && v.forward && Math.abs(((v.heading - h + 540) % 360) - 180) < 10 } finally { await native.batch([["RENDER_SCRIPT_CAMS", false, false, 0, true, false, 0], ["DESTROY_CAM", cam, false]]) } return ok',
}];
