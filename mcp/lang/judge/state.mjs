// What the game knows of each of the cast beside place and bones, read once per take: the mood in a face, what somebody
// wears, how far doors stand open, lights, dirt, tyres, whether it is drawn at all, and how far it is to water.
import { CLASSES, classOfSlot } from '../../knowledge/clothing_classes.mjs';

const DOORS = ['driver', 'passenger', 'rear left', 'rear right', 'hood', 'trunk'], COLOURS = ['black', 'white', 'grey', 'red', 'orange', 'yellow', 'green', 'blue', 'purple', 'pink', 'brown', 'navy', 'beige'];
// near: only what concerns the things themselves, no look for water.
export async function stateOf(ctx, cast, row, { near: only = false } = {}) {
  const { globals } = ctx, batch = c => globals.native.batch(c), out = {}, bodies = Object.entries(cast).filter(([, c]) => c.entity);
  await Promise.all(bodies.map(async ([n, c]) => {
    const e = c.entity, x = out[n] = {}, [alpha, drawn, held] = await batch([['GET_ENTITY_ALPHA', e], ['DOES_ENTITY_HAVE_DRAWABLE', e], ['IS_ENTITY_ATTACHED', e]]).catch(() => []);
    if (Number.isFinite(alpha)) x.alpha = alpha; if (drawn === false || drawn === 0) x.drawn = false; if (held === true || held === 1) x.held = true;
    if (c.kind === 'ped') {
      const [mood, face, ready, on, armed] = await Promise.all([e.mood?.().catch(() => null), globals.face?.read?.(e).catch(() => null), batch([['IS_PED_READY_TO_RENDER', e]]).catch(() => []), c.animal ? null : globals.wardrobe?.wearing(e).catch(() => null), batch([['IS_PED_ARMED', e, 7]]).catch(() => [])]);
      if (mood?.mood) x.mood = mood.mood; if (face?.clip) x.faceClip = true; if (ready[0] === false) x.drawn = false; if (typeof armed[0] === 'boolean') x.armed = armed[0];
      if (Array.isArray(on)) x.wears = on.map(w => ({ class: w.class || classOfSlot(w.slot), slot: w.slot, group: groupOf(w.class || classOfSlot(w.slot)), ...(w.colour ? { colour: plain(w.colour) } : {}), name: w.name }));
    } else if (c.kind === 'vehicle') {
      const r = await batch([...DOORS.map((_, i) => ['GET_VEHICLE_DOOR_ANGLE_RATIO', e, i]), ['GET_VEHICLE_DIRT_LEVEL', e], ['_IS_VEHICLE_ANY_TYRE_BURST', e], ['IS_VEHICLE_SIREN_ON', e], ['IS_VEHICLE_A_CONVERTIBLE', e, false], ['GET_CONVERTIBLE_ROOF_STATE', e]]).catch(() => []), l = await e.lights?.().catch(() => null);
      if (r.length) { x.doors = Object.fromEntries(DOORS.map((d, i) => [d, Math.round((Number(r[i]) || 0) * 100) / 100])); if (Number.isFinite(r[6])) x.dirt = r[6]; x.burst = !!r[7]; if (r[8] !== undefined && r[8] !== null) x.siren = !!r[8]; if (typeof r[9] === 'boolean') x.roof = !r[9] ? 'none' : ({ 0: 'up', 2: 'down' })[Number(r[10])] || 'moving'; }
      if (typeof l?.read?.on === 'boolean') x.lights = l.read.on;
    }
  }));
  // Water: straight down from a ring of points round the first of them.
  const p = Object.values(row?.c || {}).find(x => x?.p)?.p; if (p && !only) {
    const spots = []; for (const d of [0, 4, 8, 12, 20, 30, 40]) for (let a = 0; a < (d ? 12 : 1); a++) spots.push([d, [p[0] + d * Math.sin(a * Math.PI / 6), p[1] + d * Math.cos(a * Math.PI / 6), p[2] + 2]]);
    const r = await batch(spots.map(([, q]) => ({ name: 'GET_WATER_HEIGHT', args: [q, { buf: 8 }] }))).catch(() => null);
    // The sea lies under the land too: water counts where it is no deeper below than a quay is high, and nothing covers it.
    if (r) { const wet = spots.map(([d, q], i) => ({ d, q, z: r[i]?.value ? r[i].bufs?.[0]?.floats?.[0] : null })).filter(w => Number.isFinite(w.z) && p[2] - w.z < 8 && w.z - p[2] < 2); let near = null; if (wet.length) { const g = await Promise.all(wet.slice(0, 40).map(w => globals.world.raycast([w.q[0], w.q[1], p[2] + 3], [w.q[0], w.q[1], w.z + 0.05], { flags: 'map' }).catch(() => null))); near = wet.slice(0, 40).find((w, i) => g[i] && !g[i].hit)?.d ?? null; } for (const n of Object.keys(out)) out[n].waterM = near; }
  }
  return out;
}
const groupOf = c => CLASSES[c]?.group || null, plain = c => { const w = String(c).toLowerCase().split(/[^a-z]+/).find(x => COLOURS.includes(x) || x === 'gray'); return w === 'gray' ? 'grey' : w || String(c).toLowerCase(); };
