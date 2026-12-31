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
      !Number.isFinite(value.scale) || value.scale <= 0 || value.scale > 20)
    throw Error('A scaled subject expects { entity: prop, scale } with a numeric scale above 0 and at most 20.');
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
const norm = v => mul(v, 1 / (Math.hypot(...v) || 1));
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
  summary: 'An entity\'s model box in one request: GET_MODEL_DIMENSIONS (min/max in the model\'s own frame: +X right, +Y front, +Z up), the entity\'s position and rotation, and from them the 8 world corners (bottom face first), the world centre, size in metres (width along X, length along Y, height along Z) and the pivot (the entity position) as an offset from the box centre in the model frame (a ped\'s pivot sits near its middle; a prop\'s often at its base). For an object, optional scale (above 0, at most 20: 2 to 5 are proven in the game, 10 and 20 were tried once) estimates the box about its pivot without changing the object; use fit.scaleApplied ?? fit.scale after a successful place.fit. Not a current size measurement.',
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
  name: 'spatial.regions', sig: 'await spatial.regions(entity, { lod = 0, scale, confirm: true | false | list = false, colour = "pink", threshold = 24, settleMs = 400 } = {})',
  returns: '{ available: true, source, layout, checks: { regions, insideModelBox, outside?, distinctBoxes }, box, regions: [{ material, name, role, hash, min, max, size, centre, corners, share, insideBox, geometries, picture?: { projected, picture, inside, contained, fill, confirmed, reason?, images } }], unbounded: [{ material, name, role, why }], confirmed: true | false | null, confirmedRegions?, refutedRegions?, unconfirmedRegions?, notes }  |  { available: false, why, instead, box }',
  tags: ['material regions', 'material bounds', 'spatial', 'paint area', 'glass', 'windows', 'where is the material', 'region', 'confirm'],
  changes: 'with confirm: recolours a material for a moment and restores it',
  summary: 'Where each material of a model is: one box per material (shader), in the entity frame (min, max, size: metres right, forward, up) and in the world (centre, corners), from the bounds its geometry was authored with. material is the index entity.materials() and entity.setMaterial({ shader }) use; share is the box\'s part of the whole model box (a material with share near 1 spans the model and says nothing about where it is). A box bounds the material, it is not its surface. layout says whether the boxes are consistent with the model box read independently (GET_MODEL_DIMENSIONS): "suspect" when one lies outside it. confirm: true recolours up to two materials smaller than the model one at a time (glass first), from the camera as it stands, and compares where the picture took on that colour with where the region\'s box projects (a vehicle\'s glass is tinted with vehicle.windowTint, anything else recoloured with entity.setMaterial); confirm: [materials] names them by index, name or role. Each gets picture: { confirmed: true (at least 80% of the changed pixels and of the changed rectangle are in the projected box), false (they are not: do not trust the region), or null with a reason (out of frame, hidden, the scene changes too much by itself, no picture) }. confirmed sums that up: true only when every region tried was confirmed. Hold the camera still (cam.lookAt) and frame the model first. Checked on build 1794606036 for vehicles and building pieces; other kinds answer available: false with why when the drawable does not read.',
  example: 'const car = await spawn.vehicle("sultan", { inside: false }); await cam.lookAt(car, { distance: 7, angleDeg: 40, height: 1.5 }); const r = await spatial.regions(car, { confirm: ["glass"] }); await cam.release(); return r.regions.map(x => [x.material, x.role, x.size, x.picture && x.picture.confirmed])',
}, {
  name: 'spatial.inPicture', sig: 'await spatial.inPicture(entity, { threshold = 24, settleMs = 300, maxWidth = 640, boxOf: entity } = {})',
  returns: '{ entity, projected: [l,t,r,b], projectedFrom, coverage, cameraInside, picture: [l,t,r,b] | null, iou, inside, contained, spans, fill, changedPixels, noisePixels, restored, agrees: true | false | null, reason?, images, how }',
  tags: ['spatial', 'picture', 'screenshot', 'projected box', 'compare', 'verify', 'in frame', 'inside', 'visible', 'silhouette'],
  changes: 'hides the entity for one captured frame and shows it again',
  summary: 'Compare where an entity\'s box projects with where the entity is in the captured picture. The camera must hold still. Three frames are taken as they are (where and how much the scene moves by itself: those pixels are left out), the entity is hidden for one frame and shown again: the pixels that changed are where it was drawn (outside the projected box, pixels that only got lighter or darker, its shadow on the ground, are counted apart as shadedPixels). projected is the box from spatial.inShot (from the camera model when corners are off screen, the whole frame when the camera is inside the box); picture is the rectangle holding the changed pixels. inside is the part of the changed pixels that fall in the projected box, contained the part of the changed rectangle in it, spans how much of the projected box the changed rectangle covers, fill the changed part of the box\'s own pixels. agrees is true when the change lies in the box and is not a sliver of it (from inside the model: when nearly the whole frame changed); false when the picture contradicts the box; null with a reason when the picture cannot tell (out of frame, hidden behind something, too much movement in the scene). boxOf: another entity whose box is used in place of its own, as a control: hiding one thing must not agree with the box of another. Normalized [left, top, right, bottom], top left origin. Five pictures are attached (a script attaches at most 12).',
  example: 'const car = await spawn.vehicle("sultan", { inside: false }); await cam.lookAt(car, { distance: 8, angleDeg: 30, height: 1.5 }); try { const r = await spatial.inPicture(car); return [r.agrees, r.projected, r.picture, r.inside] } finally { await cam.release() }',
}, {
  name: 'spatial.view', sig: 'await spatial.view({ camera: any }?)',
  returns: '{ source: "projected"|"scripted", pos, forward, heading?, pitch?, roll?, rot?, fovEstimate: { horizontal?, vertical }, rendering? }',
  tags: ['camera', 'view direction', 'where the camera looks', 'forward', 'fov', 'spatial'],
  summary: 'Where the rendered camera really looks. GET_FINAL_RENDERED_CAM_ROT and GET_GAMEPLAY_CAM_ROT return the player\'s heading on this build, so the view is recovered by projecting a ring of 36 points 10 m around GET_FINAL_RENDERED_CAM_COORD (one batch) with GET_SCREEN_COORD_FROM_WORLD_COORD: the projected horizon gives roll; its centre crossing and spacing give heading, pitch and field of view (degrees, assumes 16:9). A missing or inconsistent horizon returns a warning and no model. With camera (a scripted cam handle) it reads that camera instead: GET_CAM_COORD, GET_CAM_ROT, GET_CAM_FOV and IS_CAM_RENDERING.',
  example: 'return await spatial.view()',
}, {
  name: 'spatial.modelScreenFootprint', sig: 'spatial.modelScreenFootprint(corners, camPos, { right: list, forward: list, up: list, hfov: degrees, vfov: degrees, ... }, near = 0.05)  |  spatial.modelScreenBox(corners, camPos, model: object, near)',
  returns: '{ screenBox: [x0,y0,x1,y1], coverage, silhouetteCoverage, polygon: [[x,y], ...] } or null; modelScreenBox returns only the rectangle or null',
  tags: ['framing', 'screen box', 'field of view', 'silhouette', 'coverage', 'clipping', 'projection', 'spatial'],
  summary: 'Project eight world corners in spatial.box order. Give orthonormal camera axes, both fields of view in degrees and near distance in metres. Clips the solid to the near plane, then its convex silhouette to the viewport. Screen coordinates run from 0 to 1 from the top left. coverage is the rectangle area; silhouetteCoverage is the polygon area. Null for no positive area or invalid projection inputs. Pure box geometry, not mesh pixels or occlusion.',
  example: 'const b = await spatial.box(me); return spatial.modelScreenFootprint(b.corners, spatial.toWorld(b.frame, [0, -4, 0]), { ...b.frame, hfov: 90, vfov: 60 })',
}, {
  name: 'spatial.inShot', sig: 'await spatial.inShot(entities, { occlusion = true, camera: any } = {})',
  returns: '[{ entity, onScreen, centreOnScreen, cornersVisible (0..1), screenBox: [x0,y0,x1,y1] or null, coverage, silhouetteCoverage, coverageConfidence, occluded (true/false/null), occludedBy?, distanceM, scale?, scaleSource?, partial?, screenBoxFrom?, coverageLowerBound?, cameraInside?, cameraWarning?, warning? }], camera: { pos } or spatial.view({ camera })',
  tags: ['in shot', 'on screen', 'visible', 'framing', 'camera', 'occluded', 'line of sight', 'spatial', 'scaled prop'],
  summary: 'Is it visible from the camera? Compare the onScreen flag (IS_ENTITY_ON_SCREEN), framing and occlusion separately. coverage is the fraction of screen in the enclosing rectangle, silhouetteCoverage the fraction in the clipped convex projection of the model box, not visible mesh pixels. A prop made larger or smaller is taken as it is drawn: its scale is read from the game (scaleSource "read"). To ask how it would be at another scale, pass { entity: prop, scale } instead of the prop (also in a mixed array; scaleSource "supplied"). Either scales the box, centre and probe target about the pivot. coverageConfidence: "projected" for eight valid GET_SCREEN_COORD_FROM_WORLD_COORD corners; "estimated" for a partial view rebuilt by modelScreenFootprint with a rendering camera model (16:9, near 5 cm, gameplay pose and FOV approximate); "lower bound" from only the valid projected samples when no consistent model is available; "unknown" for insufficient data (screenBox null, coverage 0 for compatibility, silhouetteCoverage null). cameraInside flags a camera in or within 5 cm of the box. A non-rendering scripted camera affects distance and occlusion, never projections. occluded tests only the line to the box centre (world, vehicles, peds, objects), skipping the player on a second probe if needed. Unknown or disabled probes give null. occludedBy is the handle hit or "world" when known.',
  example: 'const car = (await world.vehicles(30))[0]; return await spatial.inShot([car, me])',
}, {
  name: 'spatial.relation', sig: 'await spatial.relation(a, b, { touchM = 0.05 })  |  spatial.relationOf(boxA, boxB)',
  returns: '{ axes: { x|y|z: { gap, overlap, penetration, side } }, separated, contact, overlapping, touching: [faces of b], inside, separationM, penetrationM, separatingAxis, contactAxis?, distanceM, suppliedScales? }',
  tags: ['gap', 'overlap', 'contact', 'touching', 'inside', 'relation', 'between', 'penetration', 'separating axis', 'obb', 'spatial'],
  summary: 'How a sits against b. Either object can be { entity: prop, scale } to estimate the relation at that scale (suppliedScales reports the assumptions, null for a plain model). separated, contact and overlapping come from a full oriented-box separating-axis test (the 3 face normals of each box and the 9 edge cross products), so turned boxes are exact: separationM is the separation along the best separating axis (> 0 apart by at least that, named in separatingAxis, e.g. "a.x" or "a.x×b.z"; within touchM of 0 is contact, with contactAxis), penetrationM the smallest push that parts interpenetrating boxes. Per axis of b (axes.x|y|z): gap (a\'s extent against b\'s along that axis, negative = push-out through the nearer face, also as penetration), overlap (the length the two extents actually share: a 0.2 m box inside a 2 m box overlaps 0.2) and side (which side of b a\'s centre is on: left/right, back/front, bottom/top). touching lists the faces of b that a rests against (empty for an edge or corner contact), inside says a lies wholly within b, distanceM is a lower bound on the gap. Both boxes are read in one request.',
  example: 'const car = (await world.vehicles(30))[0]; return await spatial.relation(me, car)',
}];

export function install({ globals, GtaError, s, req, op, handleOf, sleep }) {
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
  const boxes = async list => await boxesOf(Array.from(list, boxSubject));
  const boxesOf = async subjects => {
    const calls = []; subjects.forEach(({ entity }, i) => calls.push(...boxCalls(need(entity), i * 6)));
    const r = await native.batch(calls);
    return subjects.map((subject, i) => boxOf(subject, r.slice(i * 6, i * 6 + 6)));
  };
  // As the things stand in the picture: an object that was made larger or smaller is drawn so, and its model's box does not say
  // it. Its scale is read from the game, unless one was given. (A crate at 1.4 was looked for in two thirds of its width.)
  const drawnBoxes = async list => {
    const plain = await boxes(list);
    return await Promise.all(plain.map(async b => {
      if (b.kind !== 'object' || b.scaleSource) return b;
      const [xy, z] = await Promise.resolve().then(async () => (await op('bounds.get', { entity: await handleOf(b.entity) })).scale).catch(() => null) ?? [];
      if (!(xy > 0) || Math.abs(xy - z) > 0.001 || Math.abs(xy - 1) < 0.001) return b;
      return { ...(await boxesOf([{ entity: b.entity, scale: xy }]))[0], scaleSource: 'read' };
    }));
  };
  const withFns = f => ({ ...f, toWorld: l => r3(toWorld(f, l)), toLocal: w => r3(toLocal(f, w)) });
  // Rectangles on screen: [left, top, right, bottom], normalized.
  const rectArea = r => r ? Math.max(0, r[2] - r[0]) * Math.max(0, r[3] - r[1]) : 0;
  const rectMeet = (a, b) => [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])];
  const rectIou = (a, b) => { const i = rectArea(rectMeet(a, b)); return i / Math.max(rectArea(a) + rectArea(b) - i, 1e-9); };
  const grow = (r, by) => [Math.max(0, r[0] - by), Math.max(0, r[1] - by), Math.min(1, r[2] + by), Math.min(1, r[3] + by)];
  // What eight box corners cover on screen now: projected by the game when all are in frame, else through the
  // calibrated camera with the near plane clipped (a box partly behind the lens, or one the camera is next to).
  const footprintOf = async corners => {
    const r = await native.batch(corners.map(p => ({ name: 'GET_SCREEN_COORD_FROM_WORLD_COORD', args: [p, { buf: 8 }, { buf: 8 }] })));
    const pts = r.map(screenPoint), visible = pts.filter(Boolean).length;
    if (visible === corners.length) return { ...screenFootprint(pts), from: 'projected', cornersVisible: 1 };
    const v = await spatial.view();
    if (v.forward && v.fovEstimate) {
      const fp = modelScreenFootprint(corners, v.pos, { ...(v.right && v.up ? { right: v.right, forward: v.forward, up: v.up } : axesFromRotation([v.pitch, v.roll, v.heading])), vfov: v.fovEstimate.vertical, hfov: v.fovEstimate.horizontal });
      return fp ? { ...fp, from: 'camera model', cornersVisible: visible / corners.length } : { screenBox: null, coverage: 0, from: 'camera model', cornersVisible: 0 };
    }
    const fp = visible >= 3 ? screenFootprint(pts.filter(Boolean)) : null;
    return { screenBox: fp?.screenBox ?? null, coverage: fp?.coverage ?? 0, from: 'lower bound', cornersVisible: visible / corners.length };
  };
  // One change, seen in the picture from a camera that does not move: three frames before it (where and how much
  // the scene changes by itself), one with the change applied, one after it is undone. box: where it is expected.
  const pictureChange = async (apply, undo, box, { threshold, settleMs, maxWidth, tint }) => {
    const capture = globals.capture;
    if (!capture || !capture.observe) return { reason: 'capture.observe is not available here' };
    const opts = { maxWidth, threshold, inside: box, ignoreMoving: true, ...(tint ? { tint } : { ignoreShading: true }) };
    let a, c, d, applied = false, failure = null;
    try {
      a = await capture.observe({ ...opts, frames: 3, everyMs: 150 });
      if (a.state !== 'captured') return { reason: `the picture could not be taken (${a.stopped || a.frames.flatMap(f => f.issues).join(', ') || a.frames.map(f => f.delta && f.delta.skipped).filter(Boolean).join(', ') || a.state})`, images: a.frames.map(f => f.image) };
      await apply(); applied = true;
      await sleep(settleMs);
      c = await capture.observe({ ...opts, frames: 1, previous: a });
    } catch (e) { failure = e; }
    finally { if (applied) await undo(); }
    if (failure) throw failure;
    await sleep(settleMs);
    // Undone: with a colour test the way back is a loss of that colour, so count any change there.
    const { tint: _t, ...plain } = opts;
    d = await capture.observe({ ...plain, frames: 1, previous: c });
    const images = [...a.frames, ...c.frames, ...d.frames].map(f => f.image);
    // The third untouched frame against the second, with the first pair's moving pixels left out: what still
    // changes by itself after masking.
    const noise = a.frames[2].delta, on = c.frames[0] && c.frames[0].delta, off = d.frames[0] && d.frames[0].delta;
    if (!on || on.skipped || on.poseChanged) return { reason: `the frames cannot be compared (${on ? on.skipped || 'the camera moved' : c.stopped || 'no frame'})`, images };
    const signal = on.changed, quiet = noise.changed;
    const picture = on.changedBox;
    const base = { picture, images, changed: signal, noise: quiet, shaded: on.shaded };
    if (signal < Math.max(tint ? 40 : 64, 4 * quiet)) return { ...base, reason: quiet > 64 ? `the scene changes by itself too much to tell (${quiet} pixels between two untouched frames, ${signal} with the change)` : `the change moved only ${signal} pixels of the picture: it is hidden, too small or out of view` };
    const net = Math.max(1, signal - quiet), netInside = Math.max(0, on.inside.changed - noise.inside.changed);
    return { ...base, inside: Number(Math.min(1, netInside / net).toFixed(3)), fill: Number((netInside / Math.max(1, on.inside.pixels)).toFixed(3)),
      restored: off && !off.skipped ? off.inside.changed >= 0.5 * netInside : null };
  };
  const regionInPicture = async (e, region, { colour, threshold, settleMs, maxWidth }) => {
    const fp = await footprintOf(region.corners);
    const head = { projected: fp.screenBox, projectedFrom: fp.from };
    if (!fp.screenBox) return { ...head, confirmed: null, reason: 'the region is out of frame' };
    const grown = grow(fp.screenBox, 0.015);
    // How to make this one material look different for a moment: a vehicle's glass takes the game's window tints
    // (its shader has no colour to swap); anything else takes a colour through entity.setMaterial.
    const tint = region.role === 'glass' && typeof e.windowTint === 'function';
    let set = null, m;
    try {
      m = await pictureChange(
        async () => { set = tint ? await e.windowTint(colour) : await e.setMaterial({ shader: region.material, color: colour }); if (tint && set && set.ok === false) throw new GtaError(set.reason || 'the tint was refused'); },
        async () => { if (tint) await e.windowTint('none'); else await e.restoreMaterials(); }, grown, { threshold: Math.min(threshold, 12), settleMs, maxWidth, tint: colour });
    } catch (err) {
      return { ...head, confirmed: null, reason: `this material could not be recoloured to test it (${String(err && err.message || err).slice(0, 160)})` };
    }
    const route = tint ? { route: 'window tint', tint: set && set.value && set.value.chosen && set.value.chosen.name } : set ? { route: set.route, state: set.state } : {};
    if (m.reason) return { ...head, ...route, confirmed: null, reason: m.reason, images: m.images };
    const contained = m.picture ? rectArea(rectMeet(m.picture, grown)) / Math.max(rectArea(m.picture), 1e-9) : 0;
    const confirmed = m.inside >= 0.8 && contained >= 0.8;
    return { ...head, ...route, picture: m.picture, inside: m.inside, contained: Number(contained.toFixed(3)), fill: m.fill, changedPixels: m.changed, noisePixels: m.noise, restored: m.restored, confirmed,
      ...(confirmed ? {} : { reason: `${Math.round(m.inside * 100)}% of the pixels that changed are in the region's projected box: the bounds do not match where the material is drawn` }), images: m.images };
  };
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
      for (const x of v.bones) if (x.pos) { points[x.name] = r3(x.pos); local[x.name] = r3(toLocal(b.frame, x.pos)); }
      return { kind: b.kind, points, local, missing: v.missing || list.filter(n => !(n in points)) };
    },
    // Where each material of the model is, from the bounds its geometry was authored with (the addon reads them
    // from the drawable: materials.regions). confirm recolours a material for one frame pair and compares where the
    // picture changed with where the region projects: the answer says which regions the picture confirmed.
    regions: async (e, { lod = 0, scale, confirm = false, colour = 'pink', threshold = 24, settleMs = 400, maxWidth = 640 } = {}) => {
      const box = await spatial.box(e, scale !== undefined ? { scale } : undefined);
      const fallback = why => ({ available: false, why, instead: 'entity.materials() for what each material is; spatial.points() for bones to anchor regions on; spatial.box() for the whole extent.', box });
      let reply;
      try { reply = await req('materials.regions', { entity: await handleOf(e), lod }); }
      catch (err) { return fallback(`The addon gave no per-material bounds (${err && err.message || err}).`); }
      const v = reply && reply.value;
      if (!reply || reply.ok === false || !v || !Array.isArray(v.materials)) return fallback(`No per-material bounds for this entity (${(reply && (reply.reason || reply.state)) || 'no answer'}).`);
      const k = scale ?? 1, vol = b => b.reduce((n, x) => n * Math.max(x, 1e-4), 1);
      const whole = vol(sub(box.max, box.min));
      // An independent source for the same model: its box from GET_MODEL_DIMENSIONS. A region outside it (beyond
      // 5% of the box's largest side) is a sign the drawable was read with the wrong layout.
      const slack = 0.05 * Math.max(...sub(box.max, box.min)) + 0.02;
      const names = new Map();
      try { for (const sh of (await e.materials()).shaders || []) names.set(sh.index, sh); } catch { /* names are optional */ }
      const regions = [], unbounded = [];
      for (const m of v.materials) {
        const known = names.get(m.shader) || {};
        const head = { material: m.shader, name: m.name || known.name || null, role: m.role && m.role !== 'unknown' ? m.role : (known.role || 'unknown'), hash: m.hash };
        if (!m.aabb) { unbounded.push({ ...head, why: m.geometryCount ? 'its geometry bounds did not read as a box' : 'no geometry uses this material at this level of detail' }); continue; }
        const min = mul(m.aabb.min, k), max = mul(m.aabb.max, k), size = sub(max, min);
        const insideBox = min.every((x, a) => x >= box.min[a] - slack) && max.every((x, a) => x <= box.max[a] + slack);
        regions.push({ ...head, min: r3(min), max: r3(max), size: r3(size), centre: r3(toWorld(box.frame, mul(add(min, max), 0.5))),
          corners: obbCorners(box.frame, min, max).map(r3), share: Number(Math.min(1, vol(size) / whole).toFixed(4)), insideBox, geometries: m.geometryCount });
      }
      if (!regions.length) return fallback(`The drawable gave no usable bounds per material (${(v.notes || []).join('; ') || v.boundsSource}).`);
      const outside = regions.filter(r => !r.insideBox).map(r => r.material);
      const out = { available: true, entity: e, lod, space: 'entity frame (metres right, forward, up) and world',
        source: v.boundsSource, layout: outside.length ? 'suspect' : 'consistent with the model box',
        checks: { regions: regions.length, insideModelBox: regions.length - outside.length, ...(outside.length ? { outside } : {}), distinctBoxes: new Set(regions.map(r => r.min.concat(r.max).join())).size },
        box, regions, unbounded, notes: (v.notes || []).filter(n => !/count check/.test(n)) };
      if (!confirm) return { ...out, confirmed: null, note: 'Bounds are the authored box of each material\'s geometry: a box, not the surface. confirm: true (or a list of materials) recolours each for a moment and compares the picture with the projected box.' };
      // Which to confirm: the ones named, else up to two (five pictures each) that are smaller than the whole (a region as large as
      // the model says nothing about where the material is).
      const wanted = Array.isArray(confirm) ? regions.filter(r => confirm.includes(r.material) || confirm.includes(r.name) || confirm.includes(r.role))
        : [...regions].filter(r => r.share < 0.6).sort((a, b) => Number(b.role === 'glass') - Number(a.role === 'glass') || b.share - a.share).slice(0, 2);
      for (const r of wanted) r.picture = await regionInPicture(e, r, { colour, threshold, settleMs, maxWidth });
      const done = wanted.filter(r => r.picture.confirmed === true).length, failed = wanted.filter(r => r.picture.confirmed === false).length;
      return { ...out, confirmed: wanted.length ? (failed ? false : done === wanted.length ? true : null) : null,
        confirmedRegions: done, refutedRegions: failed, unconfirmedRegions: wanted.length - done - failed,
        ...(wanted.length ? {} : { note: 'No region was eligible to confirm: every material spans most of the model.' }) };
    },
    // The projected box against the picture. The entity is hidden for one frame: the pixels that change are where it
    // was drawn. Compared with where its box projects (spatial.inShot), from outside or from inside the model.
    inPicture: async (entity, { threshold = 24, settleMs = 300, maxWidth = 640, boxOf } = {}) => {
      need(entity);
      const [row] = await spatial.inShot([boxOf !== undefined ? need(boxOf) : entity], { occlusion: false });
      const head = { entity, ...(boxOf !== undefined ? { boxOf } : {}), projected: row.screenBox, projectedFrom: row.screenBoxFrom || row.coverageConfidence, coverage: row.coverage, cameraInside: !!row.cameraInside };
      if (!row.screenBox) return { ...head, agrees: null, reason: 'its box is out of frame: there is nothing to compare', picture: null };
      const grown = grow(row.screenBox, 0.015);
      const m = await pictureChange(async () => { await native.batch([['SET_ENTITY_VISIBLE', entity, false]]); },
        async () => { await native.batch([['SET_ENTITY_VISIBLE', entity, true]]); }, grown, { threshold, settleMs, maxWidth });
      if (m.reason) return { ...head, agrees: null, reason: m.reason, picture: m.picture ?? null, images: m.images };
      const contained = m.picture ? rectArea(rectMeet(m.picture, grown)) / Math.max(rectArea(m.picture), 1e-9) : 0;
      const spans = m.picture ? rectArea(rectMeet(m.picture, grown)) / Math.max(rectArea(grown), 1e-9) : 0;
      // Agreement: the change lies in the projected box (shadows and reflections fall outside it), and the changed
      // rectangle is not a sliver of it. A model box is larger than the model, so the fill is well under 1 outside;
      // from inside, the model is all there is to see.
      const need1 = row.cameraInside ? { inside: 0.9, spans: 0.6 } : { inside: 0.75, spans: 0.25 };
      const agrees = m.inside >= need1.inside && contained >= 0.75 && spans >= need1.spans;
      return { ...head, picture: m.picture, iou: m.picture ? Number(rectIou(m.picture, row.screenBox).toFixed(3)) : 0,
        inside: m.inside, contained: Number(contained.toFixed(3)), spans: Number(spans.toFixed(3)), fill: m.fill, changedPixels: m.changed, shadedPixels: m.shaded, noisePixels: m.noise,
        restored: m.restored, agrees, ...(agrees ? {} : { reason: m.inside < need1.inside ? `only ${Math.round(m.inside * 100)}% of the changed pixels are in the projected box` : contained < 0.75 ? 'the changed rectangle reaches outside the projected box' : 'the change covers only a small part of the projected box' }),
        images: m.images, how: 'hidden for one frame (SET_ENTITY_VISIBLE), pixels compared with the frames before and after' };
    },
    view: async ({ camera } = {}) => {
      if (camera !== undefined && camera !== null) {
        const c = typeof camera === 'object' ? (camera.handle ?? camera.id) : camera;
        const [on, pos, rawRot, fov] = await native.batch([['IS_CAM_RENDERING', c], ['GET_CAM_COORD', c], ['GET_CAM_ROT', c, 2], ['GET_CAM_FOV', c]]);
        const rot = degrees(rawRot), fwd = axesFromRotation(rot).forward;
        return { source: 'scripted', camera: c, rendering: !!on, pos: r3(pos), rot: r3(rot), forward: r3(fwd), fovEstimate: { vertical: Number(Number(fov).toFixed(2)) } };
      }
      // Two independent readings of the rendered camera. The game's own rotation and field of view, tested by
      // projecting three points they predict (centre, 80% right, 80% up); and a horizontal ring of points round the
      // camera, which fixes heading, pitch, roll and field of view from projections alone but needs the horizon in
      // frame. The ring is preferred when both work; a steep or rolled view falls back to the tested reading.
      let pos, rawRot = null, fov = null;
      try { [pos, rawRot, fov] = await native.batch([['GET_FINAL_RENDERED_CAM_COORD'], ['GET_FINAL_RENDERED_CAM_ROT', 2], ['GET_FINAL_RENDERED_CAM_FOV']]); }
      catch { [pos] = await native.batch([['GET_FINAL_RENDERED_CAM_COORD']]); }
      const N = 36, R = 10, hs = Array.from({ length: N }, (_, i) => i * 360 / N);
      const pts = hs.map(h => add(pos, [-Math.sin(h * D2R) * R, Math.cos(h * D2R) * R, 0]));
      const rot = Array.isArray(rawRot) && rawRot.length === 3 && rawRot.every(Number.isFinite) ? degrees(rawRot) : null;
      const ax = rot && validFov(fov) ? axesFromRotation(rot) : null;
      const ty = ax ? Math.tan(fov * D2R / 2) : 0, tx = ty * 16 / 9;
      const probes = ax ? [[0, 0], [0.8, 0], [0, 0.8]].map(([u, v]) => add(pos, add(mul(ax.forward, R), add(mul(ax.right, u * tx * R), mul(ax.up, v * ty * R))))) : [];
      const r = await native.batch([...pts, ...probes].map(p => ({ name: 'GET_SCREEN_COORD_FROM_WORLD_COORD', args: [p, { buf: 8 }, { buf: 8 }] })));
      const ring = ringView(pos, r.slice(0, N).map(screenPoint));
      if (!ax) return ring;
      const want = [[0.5, 0.5], [0.9, 0.5], [0.5, 0.1]];
      const got = r.slice(N).map(screenPoint);
      const errs = got.map((g, i) => g ? Math.hypot(g[0] - want[i][0], g[1] - want[i][1]) : null);
      const tested = errs.every(e => e !== null && e <= 0.01);
      const rendered = { rot: r3(rot), fov: Number(Number(fov).toFixed(2)), tested, projectionError: errs.map(e => e === null ? null : Number(e.toFixed(4))) };
      const between = (a, b) => Math.atan2(Math.hypot(...cross(a, b)), a.reduce((n, x, k) => n + x * b[k], 0)) / D2R;
      if (ring.forward) {
        const turn = between(ring.forward, ax.forward);
        return { ...ring, right: r3(axesFromRotation([ring.pitch, ring.roll, ring.heading]).right), up: r3(axesFromRotation([ring.pitch, ring.roll, ring.heading]).up),
          rendered: { ...rendered, agrees: tested && turn <= 1 && Math.abs(ring.fovEstimate.vertical - fov) <= 1, turnDeg: Number(turn.toFixed(2)) } };
      }
      const fovOf = t => Number((2 * Math.atan(t) / D2R).toFixed(1));
      const fromAxes = (a, how) => {
        // Heading and pitch of the view direction; straight up or down has no heading of its own, the top of the
        // picture gives it. Roll from how far the picture's right dips.
        const f = a.forward, level = Math.hypot(f[0], f[1]) > 1e-3;
        const heading = (Math.atan2(-(level ? f[0] : a.up[0] * -Math.sign(f[2])), level ? f[1] : a.up[1] * -Math.sign(f[2])) / D2R + 360) % 360;
        return { source: 'rendered camera', pos: r3(pos), projected: ring.projected, heading: Number(heading.toFixed(2)), pitch: Number((Math.asin(Math.max(-1, Math.min(1, f[2]))) / D2R).toFixed(2)),
          roll: Number((level ? Math.atan2(-a.right[2], a.up[2]) / D2R : 0).toFixed(2)), forward: r3(a.forward), right: r3(a.right), up: r3(a.up),
          fovEstimate: { horizontal: fovOf(tx), vertical: fovOf(ty), assumes: '16:9' }, rendered, note: how };
      };
      if (tested) return fromAxes(ax, `The horizon ring could not fix this view (${ring.warning}); the game's camera rotation and field of view are used, tested by projecting three points they predict`);
      // The reported rotation does not predict where its own points land (a view straight down or up, where heading
      // and roll run together). Take the view axes from where two of those points did land instead, and test the
      // result on three fresh points.
      const seen = got.map((g, i) => g && { c: norm([(2 * g[0] - 1) * tx, 1, (1 - 2 * g[1]) * ty]), w: norm(sub(probes[i], pos)) }).filter(Boolean);
      if (seen.length < 2) return { ...ring, rendered };
      const triad = (a, b) => { const t1 = a, t2 = norm(cross(a, b)), t3 = cross(t1, t2); return [t1, t2, t3]; };
      const C = triad(seen[0].c, seen[1].c), Wd = triad(seen[0].w, seen[1].w);
      // World direction of a camera-space vector: sum over the triad of (v . C_k) W_k.
      const toW = v => Wd.reduce((acc, wk, k) => add(acc, mul(wk, v[0] * C[k][0] + v[1] * C[k][1] + v[2] * C[k][2])), [0, 0, 0]);
      const fit = { right: toW([1, 0, 0]), forward: toW([0, 1, 0]), up: toW([0, 0, 1]) };
      const want2 = [[0.2, 0.3], [0.75, 0.2], [0.6, 0.8]];
      const probes2 = want2.map(([u, v]) => add(pos, add(mul(fit.forward, R), add(mul(fit.right, (2 * u - 1) * tx * R), mul(fit.up, (1 - 2 * v) * ty * R)))));
      const r2 = await native.batch(probes2.map(p => ({ name: 'GET_SCREEN_COORD_FROM_WORLD_COORD', args: [p, { buf: 8 }, { buf: 8 }] })));
      const errs2 = r2.map(screenPoint).map((g, i) => g ? Math.hypot(g[0] - want2[i][0], g[1] - want2[i][1]) : null);
      rendered.refined = errs2.every(e => e !== null && e <= 0.01);
      rendered.refinedError = errs2.map(e => e === null ? null : Number(e.toFixed(4)));
      if (!rendered.refined) return { ...ring, rendered };
      return fromAxes(fit, `The horizon ring could not fix this view (${ring.warning}) and the game's camera rotation did not predict its own points (off by up to ${Math.max(...errs.filter(e => e !== null)).toFixed(3)} of the frame); the view axes were fitted to two projected points and tested on three more`);
    },
    inShot: async (entities, { occlusion = true, camera } = {}) => {
      const list = asList(entities);
      const bx = await drawnBoxes(list);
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
        // Every view ray from a point inside a box leaves through one of its faces: the box covers the whole frame.
        const within = cl.every((v, k) => v > b.min[k] && v < b.max[k]) && (!view || view.rendering);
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
          screenBox: within ? [0, 0, 1, 1] : footprint?.screenBox ?? null, coverage: within ? 1 : footprint?.coverage ?? 0,
          silhouetteCoverage: within ? 1 : footprint?.silhouetteCoverage ?? null,
          coverageConfidence: within ? 'camera inside' : footprint ? (partial ? 'lower bound' : 'projected') : 'unknown',
          ...(within ? { screenBoxFrom: 'camera inside the box' } : {}),
          occluded, ...(occludedBy ? { occludedBy } : {}), distanceM: Number(Math.hypot(...sub(b.centre, cam)).toFixed(2)),
          ...(camInside ? { cameraInside: true } : {}),
          ...(partial && !within ? { partial: true, coverageLowerBound: true } : {}),
          ...(view && !view.rendering ? { cameraWarning: 'The camera passed is not rendering: projections and onScreen are from the rendered camera, distance and occlusion from the one passed' } : {}),
          ...(within ? { warning: 'The camera is inside the model box: the box fills the frame whichever way the camera looks. How much of the picture the model itself covers is not known from the box (spatial.inPicture measures it)' } : {}),
          ...(!footprint && s[9] && !within ? { warning: camInside
            ? 'The camera is in or near the model box; too few points project to measure its area'
            : 'IS_ENTITY_ON_SCREEN says on screen but too few points project to measure an area' } : {}) };
      });
      // Use one model for the batch, never the pose of an inactive scripted camera.
      // A box with no point in frame is modelled too when the game or the box says it may be: a camera next to a
      // wall sees it with every corner off screen.
      const needModel = rows.flatMap((x, i) => (x.partial || (!x.screenBox && (x.onScreen || x.cameraInside))) && x.coverageConfidence !== 'camera inside' && (!view || view.rendering) ? [i] : []);
      if (needModel.length) {
        let m = null;
        if (view && validFov(view.fovEstimate.vertical)) {
          const v = view.fovEstimate.vertical;
          m = { ...axesFromRotation(view.rot), vfov: v, hfov: 2 * Math.atan(Math.tan(v * D2R / 2) * 16 / 9) / D2R };
        } else if (!view) {
          try {
            const pv = await spatial.view();
            if (pv.forward && pv.fovEstimate && Math.hypot(...sub(pv.pos, cam)) <= 0.05)
              m = { ...(pv.right && pv.up ? { right: pv.right, forward: pv.forward, up: pv.up } : axesFromRotation([pv.pitch, pv.roll, pv.heading])), vfov: pv.fovEstimate.vertical, hfov: pv.fovEstimate.horizontal };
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
              if (local[1] < 0.05) return true; // at or behind the lens: the projection the game gave says nothing here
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

// The picture checks stage themselves on open ground with no traffic, at noon (shadows short, the picture bright).
const STAGE = `const stage = async () => { const p = await me.pos(); if (Math.hypot(p[0] + 3118.5, p[1] + 3378.4) > 150) { await me.goto("Boone Speedway"); } const was = await game.clock(); await game.setClock(12, 0); await cam.steady({ timeout: 8 }); return was; };`;
export const checks = [{
  name: 'camera estimate and whole-model fallback are explicit', in: ['sim'],
  code: `const view = await spatial.view();
    const r = await spatial.regions(me);
    log(view, r.box.size);
    return view.pos.every(Number.isFinite) && (view.forward ? view.forward.every(Number.isFinite) : !!view.warning)
      && r.available === false && !!r.why && r.box.corners.length === 8;`,
}, {
  name: 'spatial helpers and a bad entity fail cleanly',
  code: 'const f = { pos: [10, 0, 0], ...spatial.axesFromRotation([0, 0, 90]) }; const w = spatial.toWorld(f, [0, 1, 0]); const back = spatial.toLocal(f, w); const A = { corners: spatial.obbCorners({ pos: [0,0,0], ...spatial.axesFromRotation([0,0,0]) }, [-1,-1,0], [1,1,1]) }; const B = { frame: { pos: [2,0,0], ...spatial.axesFromRotation([0,0,0]) }, min: [-1,-1,0], max: [1,1,1] }; const rel = spatial.relationOf(A, B); let why = ""; try { await spatial.box(null) } catch (e) { why = e.message } log(w, back, rel.touching, why); return Math.abs(w[0] - 9) < 1e-6 && Math.abs(back[1] - 1) < 1e-6 && rel.contact && rel.touching.includes("left") && /given but empty/.test(why)',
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
  code: 'const b = await spatial.box(me); const f = await spatial.axes(me); const p = await spatial.points(me); const rel = await spatial.relation(me, me); const [s] = await spatial.inShot([me]), v = await spatial.view(), q = await me.pos(); const [behind] = await native.batch([{ name: "GET_SCREEN_COORD_FROM_WORLD_COORD", args: [v.pos.map((x, i) => x - v.forward[i] * 5), { buf: 8 }, { buf: 8 }] }]); log(b.size, Object.keys(p.points).length, rel.inside, s, "a place behind the camera", behind); await expect("the box is round the player and its middle is where the game has them", Math.hypot(...b.centre.map((x, i) => x - q[i])) < 0.6); await expect("the player is in the shot, a place behind the camera is not", s.onScreen === true && Array.isArray(s.screenBox) && !(behind.ret ?? behind.value ?? behind.result)); return b.size[2] > 1 && b.size[2] < 2.5 && Math.abs(Math.hypot(...f.forward) - 1) < 1e-3 && "skel_head" in p.points && rel.inside',
}, {
  name: 'a scripted camera 4 m in front of the player sees it, and its straight-ahead point projects at the centre', in: ['game'], changes: true,
  code: `const f = await spatial.axes(me); const head = f.toWorld([0, 0, 0.6]), cp = f.toWorld([0, 4, 0.6]);
    const h = Math.atan2(-(head[0] - cp[0]), head[1] - cp[1]) * 180 / Math.PI;
    const [cam] = await native.batch([["CREATE_CAMERA_WITH_PARAMS", "default_scripted_camera", cp, [0, 0, h * Math.PI / 180], 50, true, 2]]);
    let ok = false;
    try {
      await native.batch([["SET_CAM_ACTIVE", cam, true], ["RENDER_SCRIPT_CAMS", true, false, 0, true, false, 0]]);
      await sleep(400);
      const [s] = await spatial.inShot([me], { camera: cam });
      const v = await spatial.view(); const vs = await spatial.view({ camera: cam });
      const ahead = vs.forward.map((x, k) => cp[k] + x * 10);
      const [p] = await native.batch([{ name: "GET_SCREEN_COORD_FROM_WORLD_COORD", args: [ahead, { buf: 8 }, { buf: 8 }] }]);
      const xy = [p.bufs[0].floats[0], p.bufs[1].floats[0]];
      log({ onScreen: s.onScreen, screenBox: s.screenBox, coverage: s.coverage, heading: v.heading, asked: h, ahead: xy, rendered: v.rendered });
      ok = s.onScreen && s.coverage > 0 && Array.isArray(s.screenBox) && vs.rendering === true && Math.abs(xy[0] - 0.5) < 0.05 && Math.abs(xy[1] - 0.5) < 0.05
        && v.forward && Math.abs(((v.heading - h + 540) % 360) - 180) < 10 && v.rendered.tested === true && v.rendered.agrees === true;
    } finally { await native.batch([["RENDER_SCRIPT_CAMS", false, false, 0, true, false, 0], ["DESTROY_CAM", cam, false]]); }
    return ok`,
}, {
  // Every view gets a screen box: level, steep (the horizon ring cannot fix it), partly out of frame, from inside.
  name: 'inShot gives a screen box in every view: level, steep, straight down, partly out of frame, and from inside the box', in: ['game'], changes: true,
  code: `const car = await spawn.vehicle("sultan", { inside: false }); const out = {};
    try {
      await sleep(1200);
      const f = await spatial.axes(car), look = async (opts, at = car) => { await cam.lookAt(at, opts); await sleep(450); const v = await spatial.view(); const [r] = await spatial.inShot([car]); return { v, r }; };
      out.level = await look({ distance: 8, angleDeg: 30, height: 1.2 });
      out.down = await look({ pos: f.toWorld([0.3, 0.2, 9]) }, f.toWorld([0, 0, 0]));
      out.steep = await look({ pos: f.toWorld([1.5, 1.5, 3.2]) }, f.toWorld([0, 0, 0]));
      out.close = await look({ distance: 3, angleDeg: 80, height: 0.4 });
      out.inside = await look({ pos: f.toWorld([0, -0.2, 0.55]), fov: 60 }, f.toWorld([0, 2, 0.6]));
      out.away = await look({ pos: f.toWorld([0, 6, 1.2]) }, f.toWorld([0, 30, 1.2]));
    } finally { await cam.release().catch(() => {}); await car.delete(); }
    for (const k in out) log(k, { source: out[k].v.source, pitch: out[k].v.pitch, rendered: out[k].v.rendered && [out[k].v.rendered.tested, out[k].v.rendered.agrees, out[k].v.rendered.refined, out[k].v.rendered.turnDeg], box: out[k].r.screenBox, from: out[k].r.screenBoxFrom || out[k].r.coverageConfidence, coverage: out[k].r.coverage, onScreen: out[k].r.onScreen });
    const box = k => out[k].r.screenBox, area = b => (b[2] - b[0]) * (b[3] - b[1]);
    return Array.isArray(box("level")) && out.level.r.coverageConfidence === "projected" && out.level.v.rendered.agrees === true
      && out.down.v.pitch < -70 && !!out.down.v.forward && (out.down.v.rendered.tested === true || out.down.v.rendered.refined === true) && out.steep.v.source === "rendered camera" && out.steep.v.rendered.tested === true
      && out.steep.r.screenBoxFrom === "camera model" && Array.isArray(box("steep")) && Array.isArray(box("down")) && area(box("down")) > 0.01 && area(box("down")) < 0.6
      && Array.isArray(box("close")) && out.close.r.screenBoxFrom === "camera model" && area(box("close")) > 0.5
      && out.inside.r.cameraInside === true && box("inside").join() === "0,0,1,1" && out.inside.r.coverage === 1
      && box("away") === null && out.away.r.onScreen === false`,
}, {
  name: 'the projected box agrees with the picture from outside and close up, and not with the box of something else', in: ['game'], changes: true, image: true,
  code: `STAGE
    const was = await stage(); const car = await spawn.vehicle("sultan", { inside: false }); let outside, close, other;
    try {
      await sleep(1500);
      const f = await spatial.axes(car);
      other = await spawn.model("prop_am_shopfront_01b", { at: f.toWorld([-9, 0, -0.3]) }); await other.freeze(true);
      await cam.lookAt(car, { distance: 8, angleDeg: 35, height: 1.6 }); await sleep(700);
      outside = await spatial.inPicture(car);
      await cam.lookAt(car, { distance: 3, angleDeg: 80, height: 0.4 }); await sleep(700);
      close = await spatial.inPicture(car);
    } finally { await cam.release().catch(() => {}); if (other) await other.delete(); await car.delete(); await game.setClock(was.hours, was.minutes); }
    log({ outside, close });
    return outside.agrees === true && outside.projectedFrom === "projected" && outside.inside >= 0.85 && outside.contained >= 0.85 && outside.iou >= 0.4 && outside.restored === true
      && close.agrees === true && close.projectedFrom === "camera model" && close.inside >= 0.9 && close.restored === true`.replace('STAGE', STAGE),
}, {
  name: 'from inside a model the picture is all model, and hiding one thing does not agree with the box of another', in: ['game'], changes: true, image: true,
  code: `STAGE
    const was = await stage(); const car = await spawn.vehicle("sultan", { inside: false }); let inside, control, other;
    try {
      await sleep(1500);
      const f = await spatial.axes(car);
      other = await spawn.model("prop_am_shopfront_01b", { at: f.toWorld([-7, 1, -0.3]) }); await other.freeze(true);
      await cam.lookAt(f.toWorld([0, 2, 0.6]), { pos: f.toWorld([0, -0.2, 0.55]), fov: 60 }); await sleep(700);
      inside = await spatial.inPicture(car);
      // Control: both in frame; the car is hidden, the box compared is the shopfront's.
      await cam.lookAt(f.toWorld([-3.5, 0.5, 0.8]), { pos: f.toWorld([-3.5, 13, 3]) }); await sleep(700);
      const both = await spatial.inShot([car, other]);
      control = await spatial.inPicture(car, { boxOf: other });
      control.both = both.map(b => b.screenBox);
    } finally { await cam.release().catch(() => {}); if (other) await other.delete(); await car.delete(); await game.setClock(was.hours, was.minutes); }
    log({ inside, control });
    return inside.agrees === true && inside.cameraInside === true && inside.projected.join() === "0,0,1,1" && inside.fill >= 0.5 && inside.spans >= 0.8
      && control.both.every(Array.isArray) && control.agrees === false && control.inside < 0.3`.replace('STAGE', STAGE),
}, {
  name: 'material regions of a car: consistent with its box, the glass confirmed in the picture and not where another material is', in: ['game'], changes: true, image: true,
  code: `STAGE
    const was = await stage(); const car = await spawn.vehicle("sultan", { inside: false }); let r, control;
    try {
      await sleep(1500);
      await cam.lookAt(car, { distance: 6, angleDeg: 40, height: 1.4 }); await sleep(700);
      r = await spatial.regions(car, { confirm: ["glass"] });
      // Control: the same tint, compared with the box of the smallest other region in frame. On screen that box can
      // overlap the windows (a mirror, a light beside the glass), so some of the change falls in it; it must hold far
      // less of the change than the glass's own box does (which holds nine tenths of it or more).
      const glass = r.regions.find(x => x.role === "glass");
      const small = r.regions.filter(x => x !== glass && x.share < 0.01 && x.share > 0).sort((a, b) => b.share - a.share)[0];
      const pts = await native.batch(small.corners.map(c => ({ name: "GET_SCREEN_COORD_FROM_WORLD_COORD", args: [c, { buf: 8 }, { buf: 8 }] })));
      const xy = pts.map(p => [p.bufs[0].floats[0], p.bufs[1].floats[0]]);
      const box = [Math.min(...xy.map(p => p[0])) - 0.01, Math.min(...xy.map(p => p[1])) - 0.01, Math.max(...xy.map(p => p[0])) + 0.01, Math.max(...xy.map(p => p[1])) + 0.01];
      const a = await capture.observe({ frames: 3, everyMs: 150, threshold: 12, tint: "pink", inside: box, ignoreMoving: true });
      await car.windowTint("pink"); await sleep(400);
      const c = await capture.observe({ frames: 1, threshold: 12, tint: "pink", inside: box, ignoreMoving: true, previous: a });
      await car.windowTint("none");
      const d = c.frames[0].delta;
      control = { region: small.material, box, changed: d.changed, inBox: d.inside.changed, part: d.changed ? d.inside.changed / d.changed : null };
    } finally { await cam.release().catch(() => {}); await car.delete(); await game.setClock(was.hours, was.minutes); }
    const glass = r.regions.find(x => x.role === "glass");
    log({ layout: r.layout, checks: r.checks, confirmed: r.confirmed, glass: { size: glass.size, share: glass.share, picture: glass.picture }, control });
    return r.available === true && r.layout === "consistent with the model box" && r.checks.insideModelBox === r.checks.regions && r.checks.distinctBoxes >= 5
      && glass.share < 0.3 && glass.picture.confirmed === true && glass.picture.inside >= 0.9 && glass.picture.contained >= 0.9 && r.confirmed === true
      && control.changed > 100 && control.part < 0.5 && glass.picture.inside - control.part >= 0.4`.replace('STAGE', STAGE),
}, {
  name: 'material regions of a building piece: the glass pane confirmed in the picture from the side it faces, unconfirmed from the side it does not show', in: ['game'], changes: true, image: true,
  code: `STAGE
    const was = await stage(); const f0 = await spatial.axes(me); let shown, hiddenSide;
    const g = await spawn.model("prop_am_shopfront_01b", { at: f0.toWorld([0, 12, 0.2]) });
    try {
      await g.freeze(true); await sleep(800);
      await cam.lookAt(g, { distance: 7, angleDeg: 205, height: 1.0 }); await sleep(700);
      shown = await spatial.regions(g, { confirm: ["glass"] });
      await cam.lookAt(g, { distance: 7, angleDeg: 25, height: 1.0 }); await sleep(700);
      hiddenSide = await spatial.regions(g, { confirm: ["glass"] });
    } finally { await cam.release().catch(() => {}); await g.delete(); await game.setClock(was.hours, was.minutes); }
    const a = shown.regions.find(x => x.role === "glass"), b = hiddenSide.regions.find(x => x.role === "glass");
    log({ layout: shown.layout, checks: shown.checks, glass: { min: a.min, max: a.max, share: a.share }, shown: a.picture, otherSide: b.picture });
    return shown.available === true && shown.layout === "consistent with the model box" && a.share < 0.5 && a.picture.confirmed === true && a.picture.inside >= 0.9 && a.picture.contained >= 0.9
      && shown.confirmed === true && b.picture.confirmed === null && !!b.picture.reason && hiddenSide.confirmed === null`.replace('STAGE', STAGE),
}];
