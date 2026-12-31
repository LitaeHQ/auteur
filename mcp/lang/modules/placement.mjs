// Placing one thing against another by their boxes, and saying how well it landed.
//
// place.fit puts a child's model box flush on a face of a parent's model box (GET_MODEL_DIMENSIONS, both in their own
// frames: +X right, +Y front, +Z top), scaled to fit that face, turned so its thin side lies along the face normal,
// and (by default) attached in the parent's frame. Every call reads the result back from the game (the child's origin
// in the parent's frame, its world rotation) and reports gapM / overlapM / rotErrDeg / posErrorM, plus an undo token:
// place.undo(token) puts back the child's position, rotation, scale and attachment as they were before the call.
// Uses spatial.mjs's box readback when that module is present, else reads GET_MODEL_DIMENSIONS itself.
const FACES = {
  front: { axis: 1, sign: 1, rot: [0, 0, 0] },
  back: { axis: 1, sign: -1, rot: [0, 0, 180] },
  right: { axis: 0, sign: 1, rot: [0, 0, -90] },
  left: { axis: 0, sign: -1, rot: [0, 0, 90] },
  top: { axis: 2, sign: 1, rot: [0, 0, 0] },
  bottom: { axis: 2, sign: -1, rot: [0, 0, 0] },
};
const ALIGNS = ['center', 'start', 'end', 'min', 'max'];
const FIT_FIELDS = ['face', 'align', 'inset', 'gap', 'scale', 'offset', 'attach', 'rot', 'bone', 'tolM'];

export const api = [
  { name: 'place.fit', sig: 'place.fit(child, parent, { face = "front", align = "center" | { u: number, v: number }, inset = 0, gap = 0, scale = "fit" | "cover" | "none" | number, offset = [0, 0, 0], rot, attach = true, tolM = 0.05 })',
    returns: '{ ok, state: "verified" | "partial", face, scale, scaleApplied?, scaleClamped?, offset, rotDeg, attached, measured: { gapM, overlapM, separationM, targetSeparationM, rotErrDeg, posErrorM, childLocal }, boxes: { parent: { min, max }, child: { min, max } (parent frame, after) }, reason?, undo }',
    tags: ['place', 'fit', 'flush', 'face', 'wall', 'window', 'snap', 'align', 'box', 'bounds', 'scale to fit', 'attach', 'shell', 'cover'],
    changes: 'moves, turns, scales and attaches the child',
    summary: 'Puts the child\'s model box flush on one face of the parent\'s model box. face: "front" (+Y) | "back" | "left" | "right" | "top" | "bottom". The child is turned like prefab walls (its +Y faces out of a side face; upright on top/bottom), or by rot (degrees, parent frame). scale: "fit" (largest scale that fits inside the face), "cover" (smallest that covers it), "none" (1) or a number; objects only, kept to 20 at most (scaleClamped says when). align: where on the face ("center"; "start" / "end" = the low / high end of the face\'s first in-plane axis; or { u, v } each -1..1 across the face). inset pushes the child into the parent (metres; negative = gap). offset is added in the parent frame; measured.targetSeparationM is gap minus inset plus the outward component of offset. attach: true hangs it with ATTACH_ENTITY_TO_ENTITY at that offset; false attaches, then detaches, leaving it in place. Then it reads back the child\'s origin in the parent\'s frame and its rotation, and checks the final attachment parent (or no parent). It reports measured.gapM (space between the faces), overlapM (how far it sinks in), rotErrDeg and posErrorM; gap/overlap are measured on the box the game has: turned by the read-back rotation and at the measured scale (scaleApplied when it differs), or at the requested scale if its measurement is unavailable (partial). These checks concern model boxes, not the visible surfaces. state is "verified" only when they are within tolM (and 2 degrees) of what was asked, otherwise "partial" with a reason. Every call returns undo, a token for place.undo in the same script; a call that throws after it began moving carries it on the error (err.undo, also named in the message). bone other than 0 is refused (the fit is in the parent entity\'s frame; use place.snap for bones), and so is a parent place.* scaled (the game multiplies the attach offset by it).',
    example: 'const car = await spawn.vehicle("emerus", { inside: false }); const p = await car.pos(); const w = await spawn.model("td_resi_wall_windows_a_3", { at: [p[0], p[1], p[2] + 5] }); const r = await place.fit(w, car, { face: "back", scale: "fit" }); log(r.measured); await place.undo(r.undo); await w.delete(); await car.delete(); return r.state' },
  { name: 'place.align', sig: 'place.align(child, parent, { face: name, align: "center" | object, inset: number, gap: number, scale = "none", offset, rot, attach = true })', returns: 'as place.fit', tags: ['place', 'align', 'flush', 'face', 'touch'],
    changes: 'moves and turns the child',
    summary: 'place.fit without scaling (scale "none" by default): sets the child against a face of the parent at its own size, aligned as asked, and reads back gap/overlap/rotation.',
    example: 'const car = await spawn.vehicle("emerus", { inside: false }); const p = await car.pos(); const box = await spawn.model("prop_am_con_crate_01a", { at: [p[0] + 3, p[1], p[2]] }); const r = await place.align(box, car, { face: "top", align: { u: 0, v: -1 } }); await box.delete(); await car.delete(); return r.measured' },
  { name: 'place.snap', sig: 'place.snap(child, target, { parent, rot, attach = true, tolM = 0.05 })', returns: '{ ok, state, target, posErrorM, attached, undo }', tags: ['place', 'snap', 'bone', 'point', 'stick'],
    changes: 'moves the child',
    summary: 'Puts the child\'s origin on a point: target is [x, y, z] (world), or a bone name of parent ("wheel_lf", "chassis", "skel_head": entity.bones() lists them), which attaches it to that bone (attach false: placed there, not attached). Reads back the distance from the target (posErrorM).',
    example: 'const car = await spawn.vehicle("emerus", { inside: false }); const p = await car.pos(); const cone = await spawn.model("prop_am_flag_cone_castle_01a", { at: [p[0] + 3, p[1], p[2]] }); const r = await place.snap(cone, "wheel_lf", { parent: car }); await cone.delete(); await car.delete(); return r' },
  { name: 'place.around', sig: 'place.around(parts, vehicle, layout = "shell" | [face, ...], { scale = "fit", inset = 0, attach = true })', returns: '{ ok, state, placed: { face: fit result | { ok: false, error, moved } }, problems, undo }', tags: ['place', 'around', 'shell', 'cover', 'vehicle', 'buildings', 'car made of buildings', 'faces'],
    changes: 'moves, scales and attaches every part',
    summary: 'Shells a vehicle (or anything with a box) with several objects, one per face: parts is a list of entities (with layout "shell" they go to front, back, left, right, top, bottom in that order) or an object { face: entity | { entity, ...fit options } }. Each face and part must be unique. Each is place.fit on its face; after all moves it checks each final pose and attachment. The answer lists each fit\'s measured gap/overlap and state, and one same-script undo token covers every moved part, including a part whose fit failed part-way (moved: true).',
    example: 'const car = await spawn.vehicle("emerus", { inside: false }); const p = await car.pos(); const walls = []; for (let i = 0; i < 5; i++) walls.push(await spawn.model("td_resi_wall_windows_a_3", { at: [p[0], p[1], p[2] + 10 + i * 5] })); const r = await place.around(walls, car, "shell"); log(Object.fromEntries(Object.entries(r.placed).map(([f, x]) => [f, x.measured]))); await place.undo(r.undo); for (const w of walls) await w.delete(); await car.delete(); return r.state' },
  { name: 'place.recheck', sig: 'place.recheck(token)', returns: '{ ok, state, placed: { face: fit result }, problems, scaleEvidence, visualConfirmed: null }', tags: ['place', 'around', 'fit', 'verify', 'drift', 'attachment', 'moving', 'shell'],
    summary: 'After a turn, a drive or another edit, measure a fit, align or around again without moving anything. Pass its same-script undo token before undo. Reads the parent and all parts together in one frame, checking relative positions, angles and attachment against the original plan. Uses the original model boxes and scale estimates (no fresh scale getter); a pass does not prove that the surfaces are visible. Reusable; does not consume undo.',
    example: 'const car = await spawn.vehicle("bogan", { inside: false }), parts = []; for (let i = 0; i < 4; i++) parts.push(await spawn.model("prop_am_con_crate_01a")); const r = await place.around(parts, car); try { await sleep(500); return await place.recheck(r.undo) } finally { await place.undo(r.undo) }' },
  { name: 'place.undo', sig: 'place.undo(token)', returns: '{ ok, restored: n, of, state, undo: token | null, entities: [{ handle, restored, posErrorM, rotErrDeg, attachedTo, wasAttachedTo, scale, priorScale?, reason? }], reason? }', tags: ['place', 'undo', 'restore', 'revert'],
    changes: 'puts entities back',
    summary: 'A child already attached without a readable offset is refused before moving it. Puts back what a place.* call changed: each entity\'s attachment (detached; re-attached when it hung on something else before), scale (the one place.* last set, else 1: priorScale says when the real prior scale was unknown), world position and rotation, read before the call. Then reads each back: an entity counts as restored only when its origin is within 0.05 m, its rotation within 2 degrees and its attachment parent (or none) matches. If the scale was reset, the scale probe must confirm it too. Checks all parts after the last move. On "partial", undo is the same token: call place.undo again to retry only the unconfirmed parts and recheck all of them.',
    example: 'const p = await me.pos(), b = await spawn.vehicle("bogan", { inside: false }), a = await spawn.model("prop_am_con_crate_01a", { at: [p[0], p[1] + 3, p[2]] }); const r = await place.fit(a, b, { face: "top" }); return await place.undo(r.undo)' },
];

export function install(ctx) {
  const { GtaError, handleOf, call1, round, vec, globals } = ctx;
  // One module instance serves several scripts. Keep tokens, model scale estimates and
  // their captured entities local to one script; let them expire when its controller does.
  const scopes = new WeakMap();
  const scope = () => {
    const key = ctx.s?.controller ?? ctx;
    if (!scopes.has(key)) scopes.set(key, { scales: new Map(), tokens: new Map() });
    return scopes.get(key);
  };
  let nextToken = 1;
  const RAD = Math.PI / 180;
  const r3 = v => v.map(x => round(x, 3));

  // Rotation matrix for [pitch X, roll Y, yaw Z] degrees in the game's order 2 (Z * X * Y as applied to a column vector).
  const matrix = ([x, y, z]) => {
    const cx = Math.cos(x * RAD), sx = Math.sin(x * RAD), cy = Math.cos(y * RAD), sy = Math.sin(y * RAD), cz = Math.cos(z * RAD), sz = Math.sin(z * RAD);
    const Rx = [[1, 0, 0], [0, cx, -sx], [0, sx, cx]], Ry = [[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]], Rz = [[cz, -sz, 0], [sz, cz, 0], [0, 0, 1]];
    const mul = (A, B) => A.map((row, i) => [0, 1, 2].map(j => row[0] * B[0][j] + row[1] * B[1][j] + row[2] * B[2][j]));
    return mul(mul(Rz, Rx), Ry);
  };
  const apply = (M, v) => M.map(row => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);
  // The axis-aligned box (in the frame the rotation turns into) of a box turned by M.
  const turnedBox = (M, b) => {
    const c = [0, 1, 2].map(i => (b.min[i] + b.max[i]) / 2), h = [0, 1, 2].map(i => (b.max[i] - b.min[i]) / 2);
    const cc = apply(M, c), hh = M.map(row => Math.abs(row[0]) * h[0] + Math.abs(row[1]) * h[1] + Math.abs(row[2]) * h[2]);
    return { min: cc.map((v, i) => v - hh[i]), max: cc.map((v, i) => v + hh[i]) };
  };

  const boxOf = async (e, where) => {
    const sp = globals.spatial;
    if (sp && typeof sp.modelBox === 'function') { try { const b = await sp.modelBox(e); if (b && b.min && b.max) return { min: b.min, max: b.max }; } catch {} }
    const model = await e.model();
    let d;
    try {
      d = await globals.native.call('GET_MODEL_DIMENSIONS', [model, { name: 'min', buf: 16 }, { name: 'max', buf: 16 }], { read: { min: { xyz: [0, 'vector3'] }, max: { xyz: [0, 'vector3'] } } });
    } catch (err) { throw new GtaError(`${where}: could not read the model box of ${model} (GET_MODEL_DIMENSIONS: ${err.message}).`); }
    const min = d && d.buffers && d.buffers.min && d.buffers.min.fields && d.buffers.min.fields.xyz;
    const max = d && d.buffers && d.buffers.max && d.buffers.max.fields && d.buffers.max.fields.xyz;
    if (!Array.isArray(min) || !Array.isArray(max) || !min.every(Number.isFinite) || !max.every(Number.isFinite) || max.some((v, i) => v < min[i]))
      throw new GtaError(`${where}: GET_MODEL_DIMENSIONS gave no usable box for ${model} (min ${JSON.stringify(min)}, max ${JSON.stringify(max)}).`);
    return { min: min.map(Number), max: max.map(Number) };
  };
  const triple = raw => {
    if (!Array.isArray(raw) || raw.length !== 3 || !raw.every(Number.isFinite)) throw new GtaError('invalid pose readback');
    return raw;
  };
  // GET_ENTITY_ROTATION answers in radians live but degrees in the simulator.
  const degrees = raw => triple(raw).map(x => ctx.s?.h?.simulator ? x : x / RAD);
  const rotOf = async e => degrees(await call1('GET_ENTITY_ROTATION', e, 2));
  const isEntity = e => e && typeof e === 'object' && typeof e.pos === 'function';

  // Never save the dynamic "player" alias in a replayable pose or a measurement plan.
  const pin = async e => {
    if (e?.handle !== 'player') return e;
    const h = await ctx.me.ref();
    if (!h || h === 'player') throw new GtaError('place: could not resolve the current character.');
    return new ctx.Ped(h);
  };

  // An unavailable attachment read is not evidence that the object is free.
  const attachmentOf = async e => {
    const a = await e.attachments();
    const v = a?.value;
    if (a?.ok === false || typeof v?.attached !== 'boolean' || (v.attached && !v.parent))
      throw new GtaError(`could not read attachment: ${a?.reason || 'missing attachment state or parent'}`);
    if (!v.attached) return null;
    // The attachment graph labels tracked parents by ledger id, not their handle.
    if (/^(veh|ped|obj|ent):[0-9]+$/.test(v.parent)) {
      const parent = (await globals.entity(v.parent))?.handle;
      if (!parent) throw new GtaError('could not resolve attachment parent ' + v.parent);
      return { ...v, parent };
    }
    return v;
  };
  // The appearance API can acknowledge a write without confirming its effect.
  const setScale = async (s, value, notes, restoring = false) => {
    const { scales } = scope();
    const setting = (await s.e.scale(value))?.settings?.scale;
    const read = Number.isFinite(setting?.read) && setting.read > 0 ? setting.read : null;
    if (setting?.confirmed !== true || read === null) {
      const why = setting?.note || (read === null ? 'no measurement' : `read ${read}`);
      notes.push(`scale ${round(value, 4)} not confirmed (${why})`);
      scales.set(s.handle, read ?? value);
    } else if (restoring && !s.scaleKnown) scales.delete(s.handle);
    else scales.set(s.handle, value);
    return read ?? value;
  };
  // Matrix and coordinate round-off can leave a tiny nonzero error even at the exact requested pose.
  const outside = (error, tolerance) => error > tolerance + 1e-9;
  const snapshot = async e => {
    const { scales } = scope();
    const handle = await handleOf(e);
    const [pos, rot] = [await e.pos(), await rotOf(e)];
    const attachedTo = await attachmentOf(e);
    if (attachedTo && !attachedTo.offset)
      throw new GtaError('place: this child is already attached and its old offset is unknown. Use a free child or undo the previous placement first.');
    return { e, handle, pos: [...triple(pos)], rot, scale: scales.get(handle) ?? 1, scaleKnown: scales.has(handle), attachedTo };
  };
  const remember = (snaps, plan) => {
    const id = `place:${nextToken++}`;
    scope().tokens.set(id, { snaps, plan, pending: new Set(snaps) });
    return id;
  };
  const using = async (token, op, run) => {
    const { tokens } = scope(), record = tokens.get(token);
    if (!record) throw new GtaError(`place.${op}: no token ${JSON.stringify(token)} in this script (tokens: ${[...tokens.keys()].join(', ') || 'none'}).`);
    if (record.busy) throw new GtaError(`place.${op}: token is already in use; await the previous call.`);
    record.busy = true;
    try { return await run(record); }
    finally { record.busy = false; }
  };
  // A call that throws after it began moving things still hands back its undo token: on the error (err.undo) and in
  // the message, so the caller can put back what moved.
  const withUndo = (err, undo) => {
    try { err.undo = undo; err.message = `${err.message} (place.undo(${JSON.stringify(undo)}) puts back what this call moved)`; } catch {}
    return err;
  };
  const mul3 = (A, B) => A.map(row => [0, 1, 2].map(j => row[0] * B[0][j] + row[1] * B[1][j] + row[2] * B[2][j]));
  const transpose = A => [0, 1, 2].map(i => [0, 1, 2].map(j => A[j][i]));
  // The angle in degrees between two rotation matrices.
  const rotAngle = (A, B) => {
    const tr = [0, 1, 2].reduce((s, i) => s + A[0][i] * B[0][i] + A[1][i] * B[1][i] + A[2][i] * B[2][i], 0);
    return Math.acos(Math.max(-1, Math.min(1, (tr - 1) / 2))) / RAD;
  };

  // Snapshot before the first write. Return a read-only check so around can finish all moves before measuring.
  const beginFit = async (snaps, child, parent, opts, where, defaults = {}) => {
    if (!isEntity(child) || !isEntity(parent)) throw new GtaError(`${where}: child and parent are entities (spawn.model(...), spawn.vehicle(...), entity(...)).`);
    for (const k of Object.keys(opts)) if (!FIT_FIELDS.includes(k)) throw new GtaError(`${where}: no field "${k}". Fields: ${FIT_FIELDS.join(', ')}.`);
    const o = { face: 'front', align: 'center', inset: 0, gap: 0, scale: 'fit', offset: [0, 0, 0], attach: true, bone: 0, tolM: 0.05, ...defaults, ...opts };
    if (typeof o.face !== 'string' || !Object.hasOwn(FACES, o.face)) throw new GtaError(`${where}: face is one of ${Object.keys(FACES).join(', ')}, got ${JSON.stringify(o.face)}.`);
    // A face is named by where the parent's own front is, and the child's front looks out of it. People and vehicles look along +Y;
    // so does what has no front. Which side a prop's front is, modules/fronts.mjs knows.
    const frontOf = async e => (await e.front?.({ look: false }).catch(() => null))?.turnDeg ?? 0;
    const [parentFront, childFront] = [await frontOf(parent), o.rot ? 0 : await frontOf(child)], ROUND = ['front', 'left', 'back', 'right'];
    const F = FACES[ROUND.includes(o.face) ? ROUND[(ROUND.indexOf(o.face) + parentFront / 90) % 4] : o.face];
    if (!(typeof o.align === 'object' && o.align && Number.isFinite(o.align.u ?? 0) && Number.isFinite(o.align.v ?? 0)) && !ALIGNS.includes(o.align))
      throw new GtaError(`${where}: align is one of ${ALIGNS.join(', ')} or { u, v } each -1..1, got ${JSON.stringify(o.align)}.`);
    if (!(['fit', 'cover', 'none'].includes(o.scale) || (Number.isFinite(o.scale) && o.scale > 0)))
      throw new GtaError(`${where}: scale is "fit", "cover", "none" or a number above 0, got ${JSON.stringify(o.scale)}.`);
    for (const k of ['offset', ...(o.rot ? ['rot'] : [])]) if (!Array.isArray(o[k]) || o[k].length !== 3 || !o[k].every(Number.isFinite)) throw new GtaError(`${where}: ${k} is three numbers, got ${JSON.stringify(o[k])}.`);
    if (!Number.isFinite(o.inset) || !Number.isFinite(o.gap)) throw new GtaError(`${where}: inset and gap are metres.`);
    if (!Number.isFinite(o.tolM) || o.tolM < 0) throw new GtaError(`${where}: tolM must be a non-negative number of metres.`);
    // The face maths and the readback are in the parent entity's frame; a bone's frame is offset and turned from it.
    if (o.bone !== 0 && o.bone != null) throw new GtaError(`${where}: bone ${JSON.stringify(o.bone)} is refused: the fit is computed and read back in the parent entity's frame, not a bone's. Use place.snap(child, "boneName", { parent }) to put a child on a bone.`);
    child = await pin(child); parent = await pin(parent);
    const parentHandle = await handleOf(parent);
    if (await handleOf(child) === parentHandle) throw new GtaError(`${where}: child and parent must be different entities.`);
    const parentScale = scope().scales.get(parentHandle);
    if (parentScale != null && parentScale !== 1) throw new GtaError(`${where}: the parent has object scale ${round(parentScale, 4)} (set by place.*); the game multiplies the attach offset by it while its model box stays unscaled, so the fit would land wrong. Fit to an unscaled parent.`);

    const [pb, cb] = [await boxOf(parent, where), await boxOf(child, where)];
    const rot = o.rot ? o.rot.map(Number) : [0, 0, ((F.rot[2] + (F.axis === 2 ? parentFront : 0) - childFront + 540) % 360) - 180];
    const M = matrix(rot);
    const tb = turnedBox(M, cb);  // the child's box turned into the parent's frame, at scale 1, origin at 0
    const n = F.axis, plane = [0, 1, 2].filter(i => i !== n);
    const faceSize = plane.map(i => pb.max[i] - pb.min[i]), childSize = plane.map(i => tb.max[i] - tb.min[i]);
    let scale = o.scale === 'none' ? 1 : typeof o.scale === 'number' ? o.scale
      : (o.scale === 'fit' ? Math.min : Math.max)(...plane.map((_, k) => childSize[k] > 1e-3 ? faceSize[k] / childSize[k] : Infinity));
    if (!Number.isFinite(scale)) scale = 1;
    let scaleClamped;
    if (scale > 20) { scaleClamped = { asked: round(scale, 3), used: 20, why: 'an object\'s scale goes up to 20' }; scale = 20; }
    if (scale < 0.01) { scaleClamped = { asked: round(scale, 4), used: 0.01, why: 'too small to see' }; scale = 0.01; }
    const sb = { min: tb.min.map(v => v * scale), max: tb.max.map(v => v * scale) };

    // Where the child's origin goes in the parent's frame.
    const off = [0, 0, 0];
    const push = o.gap - o.inset;
    off[n] = F.sign > 0 ? pb.max[n] - sb.min[n] + push : pb.min[n] - sb.max[n] - push;
    const uv = typeof o.align === 'object' ? [o.align.u ?? 0, o.align.v ?? 0]
      : o.align === 'start' || o.align === 'min' ? [-1, 0] : o.align === 'end' || o.align === 'max' ? [1, 0] : [0, 0];
    plane.forEach((i, k) => {
      const room = (pb.max[i] - pb.min[i]) - (sb.max[i] - sb.min[i]);
      const centre = (pb.min[i] + pb.max[i]) / 2 - (sb.min[i] + sb.max[i]) / 2;
      off[i] = centre + Math.max(-1, Math.min(1, uv[k])) * room / 2;
    });
    for (let i = 0; i < 3; i++) off[i] += o.offset[i];

    const wantSep = push + F.sign * o.offset[n];
    const before = await snapshot(child);
    snaps.push(before);
    const problems = [];
    let appliedScale = before.scale;
    if (scale !== before.scale || o.scale !== 'none') {
      before.scaleAttempted = true; // the write can take effect even if its reply is lost
      try {
        appliedScale = await setScale(before, scale, problems);
      } catch (err) {
        problems.push(`scale ${round(scale, 4)} not confirmed (${err.message}); assuming prior scale ${round(appliedScale, 4)}`);
      }
    }
    if (before.attachedTo) await child.detach().catch(() => {});
    const att = await child.attachTo(parent, { offset: off, rot, bone: 0 });
    if (!att || att.attached === false || att.toParent === false) problems.push(`not attached to the requested parent${att?.reason ? ': ' + att.reason : ''}`);
    // Detached fits need two more writes. Do not measure the temporary pose before those writes.
    if (!o.attach) {
      await child.detach();
      const cpos = await child.pos();
      const wantChild = mul3(matrix(await rotOf(parent)), M);
      // SET_ENTITY_ROTATION takes a vector3 in radians (build 1794606036).
      const yaw = Math.atan2(-wantChild[0][1], wantChild[1][1]);
      const pitch = Math.asin(Math.max(-1, Math.min(1, wantChild[2][1])));
      const roll = Math.atan2(-wantChild[2][0], wantChild[2][2]);
      await call1('SET_ENTITY_ROTATION', child, [pitch, roll, yaw], 2, true);
      await call1('SET_ENTITY_COORDS_NO_OFFSET', child, cpos, false, false, false, -1);
    }

    before.face = o.face;
    before.parent = parent;
    const measure = async frame => {
      const reasons = [...problems];
      const local = frame ? frame.local : triple(await call1('GET_OFFSET_FROM_ENTITY_GIVEN_WORLD_COORDS', parent, await child.pos()));
      const prot = frame ? frame.prot : await rotOf(parent), crot = frame ? frame.crot : await rotOf(child);
      const relative = mul3(transpose(matrix(prot)), matrix(crot));
      const actual = frame ? frame.actual : await attachmentOf(child);
      if (o.attach && !actual) reasons.push('no longer attached');
      else if (!o.attach && actual) reasons.push(`still attached to ${actual.parent}`);
      else if (actual && actual.parent !== parentHandle) reasons.push(`attached to ${actual.parent}, expected ${parentHandle}`);

      // Project the box at the final pose, not at the requested rotation or a pre-detach position.
      const gb = turnedBox(relative, cb);
      const childBox = { min: gb.min.map((v, i) => v * appliedScale + local[i]), max: gb.max.map((v, i) => v * appliedScale + local[i]) };
      const sep = F.sign > 0 ? childBox.min[n] - pb.max[n] : pb.min[n] - childBox.max[n];
      const posError = Math.hypot(...local.map((v, i) => v - off[i]));
      const rotError = rotAngle(M, relative);
      if (![sep, posError, rotError].every(Number.isFinite)) throw new GtaError(`${where}: invalid placement readback.`);
      // Only round the report. A deviation just outside tolerance must not pass.
      if (outside(posError, o.tolM)) reasons.push(`origin ${round(posError, 6)} m from where it was put`);
      if (outside(Math.abs(sep - wantSep), o.tolM)) reasons.push(`faces ${round(sep, 6)} m apart, asked ${round(wantSep, 6)}`);
      if (outside(rotError, 2)) reasons.push(`rotation ${round(rotError, 5)} degrees off`);
      const ok = reasons.length === 0;
      return {
        ok, state: ok ? 'verified' : 'partial', ...(ok ? {} : { reason: reasons.join('; ') }),
        face: o.face, scale: round(scale, 4), ...(appliedScale !== scale ? { scaleApplied: round(appliedScale, 4) } : {}), ...(scaleClamped ? { scaleClamped: { ...scaleClamped } } : {}), offset: r3(off), rotDeg: [...rot], attached: !!actual,
        measured: {
          gapM: round(Math.max(0, sep), 3), overlapM: round(Math.max(0, -sep), 3), separationM: round(sep, 3), targetSeparationM: round(wantSep, 3),
          rotErrDeg: round(rotError, 2), posErrorM: round(posError, 3), childLocal: r3(local), childRotDeg: r3(crot),
        },
        boxes: { parent: { min: r3(pb.min), max: r3(pb.max) }, child: { min: r3(childBox.min), max: r3(childBox.max) }, frame: 'parent' },
      };
    };
    return measure;
  };

  const fit = async (...args) => {
    const snaps = [];
    try {
      const measure = await beginFit(snaps, ...args);
      // Both in one frame: read one after the other, a car that is still dropping onto its wheels had left the part behind by
      // the time it was asked about, and a good fit read as 0.67 m off. A part follows its new parent a frame or two later.
      let result;
      for (let i = 0; i < 6 && !result?.ok; i++) { if (i) await ctx.sleep(50); result = await measure((await sample(snaps))(snaps.find(s => s.face)?.face)); }
      return { ...result, undo: remember(snaps, new Map([[result.face, measure]])) };
    } catch (err) { throw snaps.length ? withUndo(err, remember(snaps)) : err; }
  };

  // Read every pose and parent in the same game frame: a moving car would otherwise
  // seem to be pulling away from panels that are still perfectly attached to it.
  const sample = async snaps => {
    const pose = e => [
      { name: 'DOES_ENTITY_EXIST', args: [e] },
      { name: 'GET_ENTITY_COORDS', args: [e, false] },
      { name: 'GET_ENTITY_ROTATION', args: [e, 2] },
    ];
    const parts = snaps.filter(s => s.face);
    if (!parts.length) return () => undefined; // every face failed before a fit was established
    const values = await ctx.calls([...pose(parts[0].parent), ...parts.flatMap(({ e }) => [
      ...pose(e), { name: 'IS_ENTITY_ATTACHED', args: [e] }, { name: 'GET_ENTITY_ATTACHED_TO', args: [e] },
    ])]);
    if (values[0] !== true) throw new GtaError('parent no longer exists');
    const pos = triple(values[1]), prot = degrees(values[2]), inverse = transpose(matrix(prot));
    return face => {
      const i = parts.findIndex(s => s.face === face);
      if (i < 0) return undefined; // a rejected fit: keep its original error
      const [exists, point, angles, attached, target] = values.slice(3 + 5 * i);
      if (exists !== true) throw new GtaError('part no longer exists');
      if (typeof attached !== 'boolean' || (attached ? !target?.handle : target !== null))
        throw new GtaError('missing or inconsistent attachment readback');
      const local = apply(inverse, triple(point).map((v, j) => v - pos[j]));
      return { local, prot, crot: degrees(angles), actual: attached ? { parent: target.handle } : null };
    };
  };
  const report = async (plan, frame) => {
    const placed = {}, problems = [];
    for (const [face, measure] of plan) {
      try { placed[face] = await measure(frame?.(face)); }
      catch (err) { placed[face] = { ok: false, error: `readback failed: ${err?.message ?? err}`, moved: true }; }
      if (!placed[face].ok) problems.push(`${face}: ${placed[face].reason ?? placed[face].error}`);
    }
    const ok = problems.length === 0;
    return { ok, state: ok ? 'verified' : 'partial', placed, problems };
  };

  // Restore in reverse order, then check every part: later writes may disturb an earlier restore.
  const undoOne = async s => {
    const { scales } = scope(), e = s.e, notes = [];
    try {
      if (!(await e.exists())) throw new GtaError('entity no longer exists');
      await e.detach().catch(() => {});
      if (s.scaleAttempted || (scales.get(s.handle) ?? 1) !== s.scale || (scales.has(s.handle) && !s.scaleKnown)) {
        try { await setScale(s, s.scale, notes, true); }
        catch (err) { notes.push(`scale ${s.scale} not set back (${err.message})`); }
        if (!s.scaleKnown) s.priorScale = 'unknown (not set by place.* in this script): assumed 1';
      }
      await call1('SET_ENTITY_COORDS_NO_OFFSET', e, s.pos, false, false, false, -1);
      await call1('SET_ENTITY_ROTATION', e, s.rot.map(x => x * RAD), 2, true);
      if (s.attachedTo) {
        const v = s.attachedTo;
        const to = globals.entity ? await globals.entity(v.parent) : null;
        if (!to) notes.push(`cannot resolve the former parent ${JSON.stringify(v.parent)}`);
        else { try { await e.attachTo(to, { offset: v.offset, rot: v.rotDeg || [0, 0, 0], bone: v.bone || 0 }); } catch (err) { notes.push(`re-attach failed (${err.message})`); } }
      }
    } catch (err) { notes.push(err.message); }
    return notes;
  };
  const checkUndo = async (s, notes = [], tolM = 0.05) => {
    const e = s.e, out = { handle: s.handle, restored: false };
    if (s.priorScale) out.priorScale = s.priorScale;
    try {
      if (!(await e.exists())) throw new GtaError('entity no longer exists');
      const pos = triple(await e.pos()), rot = await rotOf(e);
      const att = await attachmentOf(e);
      const posError = Math.hypot(...pos.map((v, i) => v - s.pos[i])), rotError = rotAngle(matrix(rot), matrix(s.rot));
      if (![posError, rotError].every(Number.isFinite)) throw new GtaError('invalid pose readback');
      Object.assign(out, { posErrorM: round(posError, 3), rotErrDeg: round(rotError, 2), attachedTo: att?.parent ?? null, wasAttachedTo: s.attachedTo?.parent ?? null, scale: s.scale });
      if (outside(posError, tolM)) notes.push(`origin ${round(posError, 6)} m from where it was`);
      if (outside(rotError, 2)) notes.push(`rotation ${round(rotError, 5)} degrees off`);
      if (String(out.attachedTo) !== String(out.wasAttachedTo)) notes.push(`attached to ${out.attachedTo ?? 'nothing'}, was ${out.wasAttachedTo ?? 'nothing'}`);
    } catch (err) { notes.push(err.message); }
    out.restored = notes.length === 0;
    if (notes.length) out.reason = notes.join('; ');
    return out;
  };

  const place = {
    fit: (child, parent, opts = {}) => fit(child, parent, opts, 'place.fit'),
    align: (child, parent, opts = {}) => fit(child, parent, opts, 'place.align', { scale: 'none' }),
    async snap(child, target, { parent, rot, attach = true, tolM = 0.05 } = {}) {
      if (!isEntity(child)) throw new GtaError('place.snap: child is an entity.');
      if (typeof target === 'string' && !isEntity(parent)) throw new GtaError('place.snap: a bone name needs { parent } (the entity that has the bone).');
      child = await pin(child); parent = await pin(parent);
      const before = await snapshot(child);
      const undo = remember([before]);
      try {
      if (typeof target === 'string') {
        const b = await parent.bone(target);  // throws "no bone named" with what there is
        if (before.attachedTo) await child.detach().catch(() => {});
        const att = await child.attachTo(parent, { offset: [0, 0, 0], rot: rot || [0, 0, 0], bone: b.index });
        const bp = vec(b.pos), cp = vec(await child.pos());
        const didAttach = !!att && att.attached !== false;
        if (!attach) await child.detach();
        const posErrorM = round(Math.hypot(...cp.map((v, i) => v - bp[i])), 3);
        const reasons = [];
        if (!didAttach) reasons.push(`not attached${att && att.reason ? ': ' + att.reason : ''}`);
        if (posErrorM > tolM) reasons.push(`origin ${posErrorM} m from bone ${target}`);
        const ok = reasons.length === 0;
        return { ok, state: ok ? 'verified' : 'partial', ...(ok ? {} : { reason: reasons.join('; ') }), target, bone: b.index, attached: attach && didAttach, posErrorM, undo };
      }
      const p = vec(target);
      if (before.attachedTo) await child.detach().catch(() => {});
      await call1('SET_ENTITY_COORDS_NO_OFFSET', child, p, false, false, false, -1);
      if (rot) await call1('SET_ENTITY_ROTATION', child, vec(rot).map(x => x * RAD), 2, true);
      const cp = vec(await child.pos());
      const posErrorM = round(Math.hypot(...cp.map((v, i) => v - p[i])), 3);
      return { ok: posErrorM <= tolM, state: posErrorM <= tolM ? 'verified' : 'partial', target: r3(p), attached: false, posErrorM, undo };
      } catch (err) { throw withUndo(err, undo); }
    },
    async around(parts, vehicle, layout = 'shell', opts = {}) {
      if (!isEntity(vehicle)) throw new GtaError('place.around: the second argument is the entity to shell.');
      let plan;
      if (Array.isArray(parts)) {
        const order = Array.isArray(layout) ? layout : ['front', 'back', 'left', 'right', 'top', 'bottom'];
        if (layout !== 'shell' && !Array.isArray(layout)) throw new GtaError('place.around: with a list of parts, layout is "shell" or a list of faces.');
        if (parts.length > order.length) throw new GtaError(`place.around: ${parts.length} parts for ${order.length} faces (${order.join(', ')}).`);
        plan = parts.map((e, i) => [order[i], { entity: e }]);
      } else if (parts && typeof parts === 'object') {
        plan = Object.entries(parts).map(([f, v]) => [f, isEntity(v) ? { entity: v } : v]);
      } else throw new GtaError('place.around: parts is a list of entities or { face: entity | { entity, ...fit options } }.');
      if (!plan.length) throw new GtaError('place.around: provide at least one part.');
      vehicle = await pin(vehicle);
      const parentHandle = await handleOf(vehicle);
      const faces = new Set(), handles = new Set();
      for (const row of plan) {
        const [f, v] = row;
        if (typeof f !== 'string' || !Object.hasOwn(FACES, f)) throw new GtaError(`place.around: no face "${f}". Faces: ${Object.keys(FACES).join(', ')}.`);
        if (!v || !isEntity(v.entity)) throw new GtaError(`place.around: the part for "${f}" is not an entity.`);
        const entity = await pin(v.entity);
        row[1] = { ...v, entity };
        const h = await handleOf(entity);
        if (h === parentHandle) throw new GtaError('place.around: the parent cannot be one of its own parts.');
        if (faces.has(f)) throw new GtaError(`place.around: duplicate face "${f}".`);
        if (handles.has(h)) throw new GtaError(`place.around: part ${h} cannot occupy two faces.`);
        faces.add(f); handles.add(h);
      }
      const snaps = [], pending = new Map();
      for (const [f, v] of plan) {
        const { entity: e, ...own } = v;
        const prior = snaps.length;
        try {
          pending.set(f, await beginFit(snaps, e, vehicle, { ...opts, ...own, face: f }, `place.around ${f}`));
        } catch (err) {
          // A failure after the snapshot must stay in the combined undo, even if the move did not answer.
          const failure = { ok: false, error: String(err?.message ?? err), moved: snaps.length > prior };
          pending.set(f, () => ({ ...failure }));
        }
      }
      // A later move may have displaced, detached or reparented an earlier panel.
      let done; for (let i = 0; i < 6 && !done?.ok; i++) { if (i) await ctx.sleep(50); done = await report(pending, await sample(snaps).catch(() => undefined)); }  // unreadable as a whole: each by itself, so that one lost part is named
      return { ...done, undo: remember(snaps, pending) };
    },
    recheck: token => using(token, 'recheck', async ({ snaps, plan }) => {
      if (!plan) throw new GtaError('place.recheck: use a fit, align or around token before attempting undo.');
      let frame;
      try { frame = await sample(snaps); }
      catch (err) { frame = () => { throw err; }; }
      return { ...await report(plan, frame), scaleEvidence: 'original placement only', visualConfirmed: null };
    }),
    undo: token => using(token, 'undo', async record => {
      record.plan = null;
      const { snaps, pending } = record, notes = new Map(), entities = [];
      for (const s of [...snaps].reverse()) if (pending.has(s)) notes.set(s, await undoOne(s));
      for (const s of snaps) entities.push(await checkUndo(s, notes.get(s)));
      record.pending = new Set(snaps.filter((s, i) => !entities[i].restored));
      const failed = entities.filter(x => !x.restored), ok = !failed.length;
      if (ok) scope().tokens.delete(token);
      return { ok, restored: snaps.length - failed.length, of: snaps.length, undo: ok ? null : token,
        state: ok ? 'verified' : 'partial', entities, ...(ok ? {} : { reason: failed.map(x => `${x.handle}: ${x.reason}`).join('; ') }) };
    }),
  };
  return { globals: { place } };
}

export const checks = [
  { name: 'align keeps unit scale and provides a reversible measurement', in: ['sim'], changes: true,
    code: `const car = await spawn.vehicle("emerus", { inside: false });
      let box;
      try {
        box = await spawn.model("mint_am_junction_box", { at: [3, 0, 10] });
        const r = await place.align(box, car, { face: "top" });
        const again = await place.recheck(r.undo);
        const u = await place.undo(r.undo);
        log(r.scale, r.measured, again, u);
        return r.scale === 1 && Number.isFinite(r.measured.gapM) && Number.isFinite(again.placed.top.measured?.gapM) && u.restored === 1;
      } finally { if (box) await box.delete(); await car.delete(); }` },
  { name: 'bad options are refused before anything moves', in: ['sim'], changes: true,
    code: 'const car = await spawn.vehicle("emerus", { inside: false }); const p = await car.pos(); const box = await spawn.model("mint_am_junction_box", { at: [p[0] + 3, p[1], p[2]] }); const p0 = await box.pos(); const errs = []; for (const o of [{ face: "up" }, { scale: "huge" }, { align: "middle" }, { offest: [0, 0, 1] }]) { try { await place.fit(box, car, o); errs.push("ran") } catch (e) { errs.push(e.message) } } let tok = ""; try { await place.undo("place:999") } catch (e) { tok = e.message } const p1 = await box.pos(); await box.delete(); await car.delete(); log(errs, tok); return /face is one of/.test(errs[0]) && /scale is/.test(errs[1]) && /align is/.test(errs[2]) && /no option "offest"/.test(errs[3]) && /no token/.test(tok) && Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]) < 0.01' },
  { name: 'fit reads back and says whether it landed; undo puts it back', in: ['sim', 'game'], changes: true,
    code: 'const m0 = await me.pos(); const car = await spawn.vehicle("emerus", { inside: false, keepPrevious: true, at: [m0[0] + 6, m0[1], m0[2]] }); const p = await car.pos(); const w = await spawn.model("prop_am_con_crate_01a", { at: [p[0] + 4, p[1], p[2]] }); await w.freeze(true); const p0 = await w.pos(); let r = null, u = null, err = ""; try { r = await place.fit(w, car, { face: "top", scale: "none" }); u = await place.undo(r.undo); } catch (e) { err = e.message } const p1 = await w.pos(); await w.delete(); await car.delete(); log(err || JSON.stringify(r && { state: r.state, reason: r.reason, measured: r.measured, offset: r.offset })); return err ? (await game.status()).simulator === true && /model box|GET_MODEL_DIMENSIONS/.test(err) : (typeof r.measured.gapM === "number" && typeof r.measured.overlapM === "number" && typeof r.measured.rotErrDeg === "number" && ((await game.status()).simulator ? ["verified", "partial"].includes(r.state) : r.state === "verified" && r.measured.gapM < 0.05 && r.measured.overlapM < 0.05) && u.restored === 1 && Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]) < 0.1)' },
  { name: 'snap puts a point and undoes it; align and around refuse what they cannot do', in: ['sim'], changes: true,
    code: 'const car = await spawn.vehicle("emerus", { inside: false }); const p = await car.pos(); const box = await spawn.model("mint_am_junction_box", { at: [p[0] + 3, p[1], p[2]] }); const p0 = await box.pos(); const s = await place.snap(box, [p[0] + 5, p[1] + 1, p[2] + 2]); const u = await place.undo(s.undo); const p1 = await box.pos(); const errs = []; for (const f of [() => place.align(box, car, { face: "side" }), () => place.around([box], car, { up: box }), () => place.around({ roof: box }, car), () => place.around([box, box, box, box, box, box, box], car), () => place.snap(box, "chassis")]) { try { await f(); errs.push("ran") } catch (e) { errs.push(e.message) } } await box.delete(); await car.delete(); log(s, u, errs); return s.state === "verified" && s.posErrorM < 0.05 && u.restored === 1 && Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]) < 0.05 && /face is one of/.test(errs[0]) && /layout is/.test(errs[1]) && /no face "roof"/.test(errs[2]) && /7 parts for 6 faces/.test(errs[3]) && /needs \\{ parent \\}/.test(errs[4])' },
  { name: 'game: a car shelled with five scaled-down wall panels, measured per face, and undo puts all five back where they hung, detached and full size', in: ['game'], changes: true,
    code: `const p = await me.pos(); const car = await spawn.vehicle("emerus", { inside: false, keepPrevious: true, at: [p[0] + 6, p[1], p[2]] }); await car.freeze(true);
const walls = []; let r = null, u = null; const out = {};
const yes = v => v === true || v === 1 || (v && v.value === true);
const read = async () => { const pos = []; for (const w of walls) pos.push(await w.pos()); const att = (await native.batch(walls.map(w => ["IS_ENTITY_ATTACHED", w]))).map(yes); return { pos, att }; };
try {
  for (let i = 0; i < 5; i++) { const w = await spawn.model("td_resi_wall_windows_a_3", { at: [p[0] + 6, p[1], p[2] + 20 + i * 6] }); await w.freeze(true); walls.push(w); }
  const before = await read();
  r = await place.around(walls, car, "shell"); log(r.state, r.problems);
  log(JSON.stringify(Object.fromEntries(Object.entries(r.placed).map(([f, x]) => [f, x.measured && { scale: x.scale, gap: x.measured.gapM, overlap: x.measured.overlapM, rotErr: x.measured.rotErrDeg, posErr: x.measured.posErrorM }]))));
  const placed = await read(); const carAt = await car.pos();
  await shot({ focus: car, distance: 8, height: 3, angleDeg: 150 });
  u = await place.undo(r.undo);
  const after = await read();
  out.attachedWhilePlaced = placed.att.filter(Boolean).length;
  out.nearCarWhilePlaced = placed.pos.filter(q => Math.hypot(q[0] - carAt[0], q[1] - carAt[1], q[2] - carAt[2]) < 6).length;
  out.attachedAfterUndo = after.att.filter(Boolean).length;
  out.movedBackM = after.pos.map((q, i) => +Math.hypot(q[0] - before.pos[i][0], q[1] - before.pos[i][1], q[2] - before.pos[i][2]).toFixed(3));
  out.undo = { ok: u.ok, restored: u.restored, of: u.of, state: u.state, entities: u.entities.map(e => ({ restored: e.restored, posErrorM: e.posErrorM, rotErrDeg: e.rotErrDeg, attachedTo: e.attachedTo, scale: e.scale, reason: e.reason })) };
  log(JSON.stringify(out));
} finally { for (const w of walls) await w.delete().catch(() => {}); await car.delete().catch(() => {}); }
return !!r && Object.keys(r.placed).length === 5 && Object.values(r.placed).every(x => x.measured && x.measured.overlapM < 0.1 && x.measured.gapM < 0.1)
  && out.attachedWhilePlaced === 5 && out.nearCarWhilePlaced === 5
  && u.ok === true && u.restored === 5 && u.of === 5 && u.entities.every(e => e.restored === true && e.posErrorM < 0.05 && e.rotErrDeg < 1 && e.attachedTo === null && e.scale === 1)
  && out.attachedAfterUndo === 0 && out.movedBackM.every(d => d < 0.05);` },
];
