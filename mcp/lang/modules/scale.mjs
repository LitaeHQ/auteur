// How big a thing is drawn, and the box the game leaves it out of the picture by (addon/src/engine/scale.cpp).
//
// The size itself is entity.appearance({ scale }) (prefab.mjs). The checks here measure it: rays that hit at scale 1 are
// grown about the prop's origin and must hit at the grown places, and the pixels that change when the prop is hidden
// must fill the box its grown corners project to, not the box of the model's own size.
export const api = [
  { name: 'Entity.viewBox', sig: 'entity.viewBox()  |  entity.viewBox({ min: [x, y, z], max: [x, y, z] })  |  entity.viewBox("model" | "bare")',
    returns: '{ scale: [xy, z], solidScale, own, model: { min, max }, box?: { min, max }, world: { min, max }, drawRadiusM, state }', changes: 'the box the game leaves this one entity out of the picture by',
    tags: ['vanishes', 'disappears', 'pops out', 'culling', 'bounds', 'bounding box', 'scale', 'too big', 'out of the picture', 'flicker'],
    summary: 'The box by which the game decides whether a thing is in the picture at all. It is the model\'s own: something drawn larger than its model went out of the picture while part of it was still in view. entity.appearance({ scale }) and mesh.spawn set it themselves, so this is for reading, and for something else that draws outside its model. { min, max }: metres in its own axes at scale 1 (its scale is multiplied in); "model": the model\'s box times its scale; "bare": the model\'s box whatever the scale, as the game has it by itself. solidScale: the factor its collision has (null when the game keeps none for this prop: ask rays then). own: it has a box of its own; other entities of the model never change.',
    example: 'const p = await me.pos(), e = await spawn.model("prop_am_con_crate_01a", { at: [p[0] + 5, p[1], p[2]] }); await e.appearance({ scale: 3 }); return await e.viewBox()' },
];

export function install(ctx) {
  const { GtaError, op, handleOf } = ctx;
  return { into: { Entity: {
    async viewBox(box) {
      const entity = await handleOf(this);
      if (box === undefined) return await op('bounds.get', { entity });
      if (box !== 'model' && box !== 'bare' && !(Array.isArray(box?.min) && Array.isArray(box?.max))) throw new GtaError('entity.viewBox: { min: [x, y, z], max: [x, y, z] } in metres, "model" or "bare".');
      if (typeof box !== 'string' && ![0, 1, 2].every(k => Number.isFinite(box.min[k]) && Number.isFinite(box.max[k]) && box.max[k] >= box.min[k] && box.max[k] - box.min[k] < 4000)) throw new GtaError('entity.viewBox: three numbers each, min under max, at most 4000 m apart.');
      const r = await op('bounds.set', { entity, ...(typeof box === 'string' ? { [box === 'model' ? 'reset' : 'bare']: true } : { min: box.min, max: box.max }) });
      return { ...r.now, state: r.state };
    },
  } } };
}

// ---- Checks ----------------------------------------------------------------------------------------------------------
// Shared by the checks (they are scripts, each standing alone): a place in the open sky, and the measuring.
const TOOLS = `const AT = [-2536, -3214.5, 40], dir = (await capture.status()).outDir, near = (a, b, d) => a && b && a.every((v, k) => Math.abs(v - b[k]) <= d);
const START = await me.pos(), FACING = await me.heading(); await me.teleport([-2530, -3225, 8.4]);
const dims = async e => { const { min, max } = await spatial.box(e); if (!max.every((v, k) => v - min[k] > 0.01)) throw new Error('the model has no size: nothing would be measured'); return [min, max]; };
const put = async (m, at, heading = 0) => { const e = await spawn.model(m, { at, heading }); await e.freeze(true); await e.setPos(at); await sleep(250); return e; };
const project = async (p, [lo, hi], s) => { const c = [0, 1, 2, 3, 4, 5, 6, 7].map(i => [0, 1, 2].map(k => p[k] + s * (i >> k & 1 ? hi : lo)[k])), r = await native.batch(c.map(q => ({ name: 'GET_SCREEN_COORD_FROM_WORLD_COORD', args: [q, { buf: 8 }, { buf: 8 }] }))), x = r.map(q => q.bufs[0].floats[0]), y = r.map(q => q.bufs[1].floats[0]); return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)]; };
const pic = async n => (await shot({ format: 'png', maxWidth: 640, overlay: false, fresh: true, attach: false, verdict: false, save: dir + '/' + n + '.png' })).saved;
// The box of what changes when the prop is hidden, looked for in the part of the picture round it. Shown, hidden, hidden, shown:
// both pairs must be alike, else the take is worthless and is made again, six times at most (a bird, a car behind it, a camera
// not at rest yet, or a picture taken before the prop was gone). Frames are waited for, not time alone: a busy lane draws few.
const frames = async n => { for (let k = 0; k < n; k++) await native.batch([['GET_FRAME_COUNT']]); };
const drawn = async (e, n, part = [0, 0.13, 1, 1]) => { for (let k = 0; k < 6; k++) { const on = await pic(n); await e.visible(false); await frames(8); const off = await pic(n + '-hidden'), off2 = await pic(n + '-hidden2'); await e.visible(true); await frames(8); const back = await pic(n + '-back');
  if (vision.diff(on, back, part).changedBox || vision.diff(off, off2, part).changedBox) { await cam.steady({ box: part, timeout: 6 }); continue; } return vision.diff(on, off, part).changedBox; } throw new Error(n + ': something kept moving behind the prop'); };
const round13 = b => { const w = (b[2] - b[0]) * 0.3 + 0.03, h = (b[3] - b[1]) * 0.3 + 0.03; return [Math.max(0, b[0] - w), Math.max(0.13, b[1] - h), Math.min(1, b[2] + w), Math.min(1, b[3] + h)]; };
const overlap = (a, b) => { const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]), i = Math.max(0, w) * Math.max(0, h), size = q => (q[2] - q[0]) * (q[3] - q[1]); return i / (size(a) + size(b) - i); };
// Where a grid of 147 rays, 49 along each axis and right through, meets the prop first, in metres of the unscaled model (null:
// the ray passes it): the same list at every scale. da, db: all of them moved sideways by so many metres.
const rays = async (e, p, [lo, hi], s, da = 0, db = 0) => await Promise.all([0, 1, 2].flatMap(axis => Array.from({ length: 49 }, async (_, i) => { const [a, b] = [0, 1, 2].filter(k => k !== axis), u = (Math.floor(i / 7) + 0.5) / 7, v = (i % 7 + 0.5) / 7, q = end => [0, 1, 2].map(k => p[k] + s * (k === axis ? (end ? lo[k] - 0.3 : hi[k] + 0.3) : lo[k] + (k === a ? u : v) * (hi[k] - lo[k]) + (k === a ? da : k === b ? db : 0)));
  const r = await world.raycast(q(false), q(true)); return r.hit && r.entity?.handle === e.handle ? r.pos.map((v, k) => (v - p[k]) / s) : null; })));
// The prop as the rays see it at scale 1, and what lies 1 cm beside each ray, on eight sides.
const shape = async (e, p, box) => { const one = await rays(e, p, box, 1), beside = []; for (const da of [-0.01, 0, 0.01]) for (const db of [-0.01, 0, 0.01]) if (da || db) beside.push(await rays(e, p, box, 1, da, db)); return { one, beside: one.map((_, i) => beside.map(b => b[i])) }; };
// Whether a prop is hit where it is drawn. The shape at scale 1 decides which rays can tell, before anything grows. A face ray
// meets the prop, and so do its eight neighbours at much the same depth: each of them must be met again within 2 cm. A clear
// ray passes it, and so do its neighbours: none may be met now. The rest run along an edge or down a steep side, where 1 cm
// sideways moves a hit by far more or loses it: they are counted and logged, and prove nothing either way.
const judge = ({ one, beside }, now) => { const at = [...one.keys()], ax = i => Math.floor(i / 49), face = at.filter(i => one[i] && beside[i].every(n => n && Math.abs(n[ax(i)] - one[i][ax(i)]) < 0.02)), clear = at.filter(i => !one[i] && beside[i].every(n => !n)), edge = at.filter(i => one[i] && !face.includes(i)), met = a => a.filter(i => near(one[i], now[i], 0.02)), lost = face.filter(i => !near(one[i], now[i], 0.02)), won = clear.filter(i => now[i]);
  return { ok: face.length >= 20 && !lost.length && !won.length, faces: face.length, kept: face.length - lost.length, won: won.length, edges: edge.length, edgesKept: met(edge).length, differ: [...lost, ...won].map(i => [i, one[i], now[i]]) }; };
`;
// Whatever happens in between, time runs as before and the player goes back to where they stood.
const fromHere = body => TOOLS + `try {${body}
} finally { await world.slowMotion(1); await me.teleport(START, { exact: true }); await me.setHeading(FACING); }`;
const sized = (props, n) => ({ name: `props at 2, 3 and 5 are drawn and hit at that size (${n})`, in: ['game'], changes: true, timeoutS: 100, code: fromHere(`
// The clouds and the traffic behind the prop nearly stand still: they must not differ between the pictures of one take.
await world.slowMotion(0.05); const seen = []; let ok = true;
for (const [m, s] of ${JSON.stringify(props)}) {
  const e = await put(m, AT); try {
    const p = await e.pos(), box = await dims(e), was = await e.viewBox(), tall = Math.max(...box[1].map((v, k) => v - box[0][k])), mid = z => p.map((v, q) => v + z * (box[0][q] + box[1][q]) / 2);
    const look = async (z, [k, near, angleDeg, fov], n) => { const distance = z * near; await cam.lookAt(mid(z), { distance, height: -distance * 0.12, angleDeg, fov }); await sleep(450); return await drawn(e, 'scale-' + m + '-' + k + n, round13(await project(p, box, z))); };
    const views = [['near', tall * 2.6, 30, 45], ['side', tall * 2.6, 160, 45], ['far', tall * 18, 250, 7]], one = await shape(e, p, box), first = [], small = judge(one, await rays(e, p, box, s)); for (const v of views) first.push(await look(1, v, '-at1'));
    const set = await e.appearance({ scale: s }), grown = await rays(e, p, box, s), out = [], f = x => +x.toFixed(2), area = q => (q[2] - q[0]) * (q[3] - q[1]);
    for (const [i, v] of views.entries()) { const got = await look(s, v, ''), want = await project(p, box, s), small = await project(p, box, 1);
      out.push([v[0], got && first[i] ? f(overlap(got, first[i])) : 0, got ? f(overlap(got, want)) : 0, got ? f(area(got) / area(small)) : 0, !!got && got.every((x, k) => k < 2 ? x > want[k] - 0.02 : x < want[k] + 0.02)]); }
    await e.appearance({ scale: 1 }); const back = await rays(e, p, box, 1), after = await e.viewBox(), hit = judge(one, grown), again = judge(one, back), restored = again.ok && again.edgesKept === again.edges && after.own === was.own && near(after.world.min, was.world.min, 0.01) && near(after.world.max, was.world.max, 0.01);
    // The control, small: the grown rays cast at the prop before it grew, which is what a collision left at scale 1 gives. The
    // same judge must refuse it.
    // Seen from s times as far it must cover the same part of the picture as at 1 (unscaled it would cover 1 / s² of it), lie
    // in its grown box, and be larger than the box of the unscaled model.
    const good = hit.ok && !small.ok && out.every(([, twin, , unscaled, inside]) => twin > 0.8 && inside && unscaled > 1.2) && restored; ok &&= good; seen.push([m, s, good, set.settings.scale.read ?? null, hit.kept + '/' + hit.faces + ' faces, ' + hit.won + ' won, ' + hit.edgesKept + '/' + hit.edges + ' edges; left small: ' + small.kept, restored, out, hit.differ]);
  } finally { await cam.release().catch(() => {}); await e.delete().catch(() => {}); }
}
// First the counts, short, for only the start of a passing check's log is printed: faces met again, e: edges, s: left small.
log(seen.map(q => q[0].split('_').slice(2, 4).join(' ') + ' x' + q[1] + ' ' + q[4].replace(' faces, 0 won, ', ' e').replace(' edges; left small: ', ' s')).join('; ')); log(JSON.stringify(seen)); return ok`) });

export const checks = [
  // Without the game: what must be refused, each beside a neighbour that must not be, so that refusing everything fails too.
  { name: 'a scale of 0, below 0, over 20 or no number is refused, and so are a person, a car and something deleted', in: ['sim', 'game'], changes: true, code: `
const p = await me.pos(), said = async f => { try { const r = await f(); return r?.state === 'failed' ? 'failed: ' + r.reason : ''; } catch (e) { return e.message; } };
const e = await spawn.model('prop_am_con_crate_01a', { at: [p[0] + 4, p[1], p[2]] }), h = await spawn.ped('a_m_x_aa_activewear_casual_mixed_mid_00', { at: [p[0] + 7, p[1], p[2]] }), c = await spawn.vehicle('emerus', { inside: false }), gone = await spawn.model('prop_am_con_crate_01a', { at: [p[0] + 9, p[1], p[2]] }); await gone.delete();
try { const s = v => () => e.appearance({ scale: v }), rows = [];
  for (const [n, f, want] of [['0', s(0), /above 0/], ['-1', s(-1), /above 0/], ['word', s('big'), /is a number/], ['21', s(21), /at most 20/], ['20', s(20), null], ['0.5', s(0.5), null], ['1', s(1), null], ['person', () => h.appearance({ scale: 2 }), /objects only/], ['person at 1', () => h.appearance({ scale: 1, alpha: 200 }), null], ['car', () => c.appearance({ scale: 2 }), /objects only/], ['gone', () => gone.appearance({ scale: 2 }), /not exist|gone|deleted/]]) { const m = await said(f); rows.push([n, m.slice(0, 90), want ? want.test(m) : !m]); }
  log(JSON.stringify(rows.filter(r => !r[2])), rows.length); return rows.every(r => r[2]);
} finally { await e.delete(); await h.delete(); await c.delete(); }` },
  { name: 'a view box that is half, upside down, too large or a wrong word is refused before anything is sent', in: ['sim', 'game'], changes: true, code: `
const p = await me.pos(), e = await spawn.model('prop_am_con_crate_01a', { at: [p[0] + 4, p[1], p[2]] }), said = async b => { try { await e.viewBox(b); return ''; } catch (x) { return x.message; } };
try { const bad = [{ min: [0, 0, 0] }, 'small', { min: [1, 1, 1], max: [0, 0, 0] }, { min: [0, 0, 0], max: [5000, 1, 1] }, { min: [0, 0], max: [1, 1] }], all = []; for (const b of bad) all.push(await said(b));
  // A right one gets past these: in the game it is done, in the simulator the answer is that it draws nothing.
  const good = await said({ min: [-1, -1, 0], max: [1, 1, 2] }); log(JSON.stringify([all, good])); return all.every(m => /^entity\\.viewBox: /i.test(m)) && !/^entity\\.viewBox: /i.test(good);
} finally { await e.delete(); }` },
  sized([['prop_am_con_crate_01a', 3], ['prop_am_bench_15a', 2], ['prop_am_vase_18b', 5]], 'crate, bench, vase'),
  sized([['prop_am_chair_deck_01a', 3], ['prop_am_bin_06c', 2], ['mint_public_toilet_01d', 5]], 'deck chair, bin, toilet'),
  sized([['prop_am_sofa_03a_3s', 2], ['prop_am_chair_wood_18a', 5], ['prop_am_chair_office_02a', 3]], 'sofa, wooden chair, office chair'),
  sized([['prop_am_trophy_deer_skull_01a', 5], ['prop_am_pallet_box_17b', 2], ['prop_am_barbell_benchpress_castiron_01a', 3]], 'skull, pallet box, barbell'),
  { name: 'the top of a crate at 5 stays in the picture when its foot leaves it, and the crate beside it stays as it was', in: ['game'], changes: true, timeoutS: 100, code: fromHere(`
await world.slowMotion(0.05); const m = 'prop_am_con_crate_01a', e = await put(m, AT), n = await put(m, [AT[0] + 12, AT[1], AT[2]]); try { const box = await dims(e);
  const was = await n.viewBox(), before = await shape(n, await n.pos(), box), p = await e.pos(); await e.appearance({ scale: 5 }); const v = await e.viewBox(), other = await n.viewBox(), next = await rays(n, await n.pos(), box, 1), beside = judge(before, next);
  await cam.lookAt([p[0], p[1], p[2] + box[1][2] * 5 + 0.6], { distance: 6, height: 1.5, angleDeg: 0 }); await sleep(450); const withBox = await drawn(e, 'scale-top');
  await e.viewBox('bare'); await sleep(300); const without = await drawn(e, 'scale-top-bare'); await e.viewBox('model'); await sleep(300); const again = await drawn(e, 'scale-top-again');
  const grown = v.box.max.every((x, k) => Math.abs(x - 5 * box[1][k]) < 0.01), size = q => q ? +((q[2] - q[0]) * (q[3] - q[1])).toFixed(3) : 0;
  log(JSON.stringify({ grown, withBox: size(withBox), bare: size(without), again: size(again), beside, other }));
  return expect('box is five times the model\\'s', grown) && expect('top drawn', size(withBox) > 0.1) && expect('without its box it is left out', size(without) < 0.02) && expect('and back', size(again) > 0.1) && expect('neighbour as it was: ' + JSON.stringify([was, other, beside]), other.own === was.own && other.scale.every(x => x === 1) && near(other.world.min, was.world.min, 0.01) && near(other.world.max, was.world.max, 0.01) && beside.ok && beside.edgesKept === beside.edges);
} finally { await cam.release().catch(() => {}); await e.delete(); await n.delete(); }`) },
  { name: 'a cone dropped on a crate at 4 comes to rest on top of it', in: ['game'], changes: true, timeoutS: 60, code: fromHere(`
const m = 'prop_am_con_crate_01a', e = await put(m, [-2536, -3214.5, 8.4]), out = {}; let d; try {
  const box = await dims(e), p = await e.pos(); for (const s of [1, 4]) { if (s > 1) await e.appearance({ scale: s }); const top = p[2] + s * box[1][2]; d = await spawn.model('prop_am_roadcone_01a', { at: [p[0], p[1], top + 1.2], heading: 0 }); const r = await place.settle(d), foot = r.pos[2] + (await spatial.box(d)).min[2]; out[s] = { topAt: +top.toFixed(2), landedAt: +foot.toFixed(2), fellM: r.movedM, on: r.restsOn?.entity?.handle === e.handle }; await d.delete(); d = null; }
  log(JSON.stringify(out)); return [1, 4].every(s => out[s].on && out[s].fellM > 1 && Math.abs(out[s].landedAt - out[s].topAt) < 0.08) && out[4].landedAt - out[1].landedAt > 2.5;
} finally { await e.delete(); await d?.delete(); }`) },
  { name: 'a part found by prefab.parts and a panel planned by backdrop.plan are built at 3, drawn and hit at that size', in: ['game'], changes: true, timeoutS: 100, code: fromHere(`
await world.slowMotion(0.05); const seen = []; let ok = true;
const part = async (m, w) => (await prefab.parts({ query: m, size: [w * 3, null, null], orient: 'fixed', scale: [1, 5], tolerance: 0.01 })).matches.find(x => x.part.model === m)?.part;
// A panel that covers its subject from no nearer size: at 1.99 the plan is blocked.
const panel = (m, [lo, hi], scales) => backdrop.plan({ panel: { model: m, source: 'model', box: { min: lo, max: hi } }, planes: [{ id: 'rear', pos: AT, envelope: [-6, -5, 6, 6] }], scales, shots: [{ id: 'wide', view: { pos: [AT[0], AT[1] - 8, AT[2]], target: AT, fov: 48 }, subjects: { subject: { min: [-0.25, -0.2, -0.6], max: [0.25, 0.2, 0.6], frame: { pos: [AT[0], AT[1] - 3, AT[2]], rot: [0, 0, 0] } } } }] });
for (const [how, m] of [['part', 'prop_am_pallet_box_17b'], ['panel', 'prop_am_con_crate_01a']]) { let e = await put(m, AT), a; try {
  const box = await dims(e), p1 = await e.pos(), one = await shape(e, p1, box), small = judge(one, await rays(e, p1, box, 3)); await e.delete(); e = null;
  let spec; if (how === 'part') { const found = await part(m, box[1][0] - box[0][0]); spec = { root: { anchor: true }, at: AT, parts: [{ ...found, name: 'big' }] }; }
  else { const less = panel(m, box, [1, 1.99]), plan = panel(m, box, [1, 1.99, 3]); if (less.state !== 'blocked' || plan.state !== 'planned') throw new Error('the plan: ' + less.state + ', ' + plan.state + ' ' + plan.reason); spec = setLayout.export(plan.spec, { anchor: 'backdropPlane' }).spec; }
  const asked = spec.parts[0].scale; a = await prefab.build(spec); const big = a.parts[spec.parts[0].name]; if (!big || big.handle === a.root.handle) throw new Error('that is the anchor, not the part'); await sleep(500);
  const p = await big.pos(), hit = judge(one, await rays(big, p, box, 3)), c = p.map((v, k) => v + 3 * (box[0][k] + box[1][k]) / 2), tall = 3 * Math.max(...box[1].map((v, k) => v - box[0][k])), inside = [];
  for (const [k, angleDeg] of [['front', 30], ['back', 200]]) { await cam.lookAt(c, { distance: tall * 2.6, height: -tall * 0.3, angleDeg, fov: 45 }); await sleep(450); const want = await project(p, box, 3), got = await drawn(big, 'scale-' + how + '-' + k, round13(want)); inside.push(!!got && overlap(got, want) > 0.35 && got.every((x, i) => i < 2 ? x > want[i] - 0.02 : x < want[i] + 0.02)); }
  const good = Math.abs(asked - 3) < 0.01 && hit.ok && !small.ok && inside.every(Boolean); ok &&= good; seen.push([how, m, asked, good, hit.kept + '/' + hit.faces + ' faces, ' + hit.won + ' won; left small: ' + small.kept, inside, a.report.state, hit.differ.slice(0, 4)]);
} finally { await cam.release().catch(() => {}); await e?.delete(); await a?.delete({ includeRoot: true }); } }
log(JSON.stringify(seen)); return ok`) },
  { name: 'a tower of one\'s own stays in the picture when its foot leaves it', in: ['game'], changes: true, timeoutS: 90, code: fromHere(`
const W = 1.5, H = 14, A = [AT[0], AT[1], AT[2]], shape = { vertices: [[-W, -W, 0], [W, -W, 0], [W, W, 0], [-W, W, 0], [-W, -W, H], [W, -W, H], [W, W, H], [-W, W, H]], triangles: [[0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7], [4, 5, 6], [4, 6, 7], [0, 2, 1], [0, 3, 2]] };
const m = await mesh.spawn(shape, { at: A, picture: '#FF00FF', gloss: 0 }), look = async n => { const out = []; for (const [k, h, distance, height, angleDeg] of [['top', 12, 7, 1, 0], ['up', 13.5, 9, 3, 90], ['mid', 8, 6, 0, 200]]) { await cam.lookAt([A[0], A[1], A[2] + h], { distance, height, angleDeg }); await sleep(450); out.push(+vision.colourIn(await pic('tower-' + k + n), [0.3, 0.3, 0.7, 0.9], '#FF00FF').fraction.toFixed(2)); } return out; };
try { const on = await look(''); await m.entity.viewBox('bare'); await sleep(300); const bare = await look('-bare'); log(m.model, m.state, m.boxNote, on, bare); return on.every(v => v > 0.3) && Math.min(...bare) < 0.05; } finally { await cam.release().catch(() => {}); await m.entity.delete(); }`) },
];
