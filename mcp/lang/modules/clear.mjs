// Removing things: one entity, or everything of a kind around a point.
import { noLostOptions } from '../given.mjs';

export const api = [
  { name: 'Entity.delete', sig: 'entity.delete({ force = false } = {})', returns: '{ deleted, stood: { pos, heading }, state, reason? }', tags: ['delete', 'remove', 'despawn', 'destroy', 'get rid of'], changes: 'entity',
    summary: 'Remove one entity from the world. The game takes a frame or two to do it, so the answer comes after that: deleted: true (state "verified") when it is gone, deleted: false (state "failed") with the reason when the game keeps it (the player is in it, someone is driving it, or it belongs to the story or to a running script of the game). The player is never deleted. stood: where it was, for what comes in its place: spawn.vehicle(model, { at: r.stood.pos, heading: r.stood.heading }). For many at once use world.clear().',
    example: 'const car = await spawn.vehicle("bogan", { inside: false }); const r = await car.delete(); await check("gone", r.deleted); return r' },
  { name: 'world.clear', sig: 'world.clear({ radius = 100, kinds = "vehicles", center, keepMine = false, keep = [] } = {})', returns: '{ found, deleted, remaining, left: [{ handle, kind, model, distanceM, why }], radiusM, keptMine, state }', tags: ['remove everything', 'clean up', 'everything you spawned', 'everything I spawned', 'world', 'clear', 'despawn', 'delete all', 'remove all', 'wipe', 'empty', 'traffic', 'nearby', 'every car', 'everyone'], changes: 'world',
    required: ['found', 'deleted', 'remaining'],
    summary: 'Remove every vehicle (or "peds", "objects", "all", or a list of those) within radius metres of the player (or of center), in one request: the game deletes over a few frames, then everything is checked again. It answers how many were found, how many went, and each one that stayed with the reason (someone is driving it; the game keeps story vehicles and what its own scripts own): state is "verified" when nothing stayed, "partial" otherwise. The player and the vehicle the player is in are never removed; keepMine: true spares what Auteur created, keep: [entities] spares those. Traffic and people come back by themselves as the game repopulates the street.',
    example: 'const r = await world.clear({ radius: 100 }); await check("street cleared", r.remaining === 0 || r.left.every(x => x.why)); return r' },
];

export function install({ op, handleOf, GtaError, Entity, files, round }) {
  return { into: { world: {
    async clear(q = {}) {
      if (!q || typeof q !== 'object' || Array.isArray(q)) throw new GtaError('world.clear({ radius, kinds, center, keepMine, keep }).');
      const known = ['radius', 'kinds', 'center', 'keepMine', 'keep'];
      const unknown = Object.keys(q).filter(k => !known.includes(k));
      if (unknown.length) throw new GtaError(`world.clear has no option ${unknown.map(k => `"${k}"`).join(', ')}. Options: ${known.join(', ')}.`);
      // Without them more would go than was meant: what should be spared, or everything within the usual 100 m.
      noLostOptions(q, known, 'world.clear', GtaError);
      const params = { ...q };
      if (q.center instanceof Entity) params.center = await q.center.pos();
      if ('keep' in q) params.keep = await Promise.all([q.keep].flat().map(e => (e instanceof Entity ? handleOf(e) : e)));
      const v = await op('world.clear', params, { timeout: 30000 });
      return { ...v, left: (v.left || []).map(x => ({ ...x, model: files.modelName(x.model) || x.model, distanceM: round(x.distanceM, 1) })), kinds: (v.kinds || []).filter(Boolean) };
    },
  } } };
}

export const checks = [
  { name: 'a delete answers after the game acted, with the truth', changes: true, in: ['sim'], code: 'const car = await spawn.vehicle("emerus", { inside: false }); const r = await car.delete(); const again = await car.delete(); return r.deleted === true && r.state === "verified" && (await car.exists()) === false && again.deleted === true' },
  // Away from where the other checks work (600 m east), so the street they rely on stays as it is.
  { name: 'clear the street and say what stayed', changes: true, in: ['sim'], code: 'const p = await me.pos(); const c = [p[0] + 600, p[1], p[2]]; const cars = []; for (const dx of [0, 6, 12]) cars.push(await spawn.vehicle("granger", { inside: false, keepPrevious: true, at: [c[0] + dx, c[1], c[2]] })); const mine = cars[0]; const before = (await world.pools({ kinds: "vehicles", radius: 40, center: c })).vehicles.length; const kept = await world.clear({ radius: 40, center: c, keep: [mine] }); const still = await mine.exists(); const all = await world.clear({ radius: 40, center: c }); const after = (await world.pools({ kinds: "vehicles", radius: 40, center: c })).vehicles.length; log(before, kept.deleted, kept.keptAsked, all.deleted, after); let bad = ""; try { await world.clear({ kinds: "cars" }) } catch (e) { bad = e.message } return before === 3 && kept.deleted === 2 && kept.keptAsked === 1 && kept.state === "verified" && still && all.deleted === 1 && all.remaining === 0 && after === 0 && (await mine.exists()) === false && /kinds is/.test(bad)' },
  { name: 'game: vehicles within the radius go, one that is spared and one outside it stay, and each that stays is accounted for', changes: true, in: ['game'], code: 'const p = await me.pos(), car = async (dx, dy) => await spawn.vehicle("emperor", { inside: false, keepPrevious: true, at: [p[0] + dx, p[1] + dy, p[2]] }), [a, b, spared, far] = [await car(8, 0), await car(-8, 0), await car(0, 9), await car(0, 95)]; try { const before = (await world.pools({ kinds: "vehicles", radius: 60 })).vehicles.length, r = await world.clear({ radius: 60, keep: [spared] }); const left = (await world.pools({ kinds: "vehicles", radius: 60 })).vehicles.length; log(r.found, "found", r.deleted, "deleted", r.remaining, "stayed", JSON.stringify(r.left.slice(0, 6)), "pools now", left, "before", before); await expect("three of ours or more were there, and the two that are not spared are gone", before >= 3 && r.deleted >= 2 && !(await a.exists()) && !(await b.exists())); await expect("the spared one and the one 95 m away stand", r.keptAsked === 1 && await spared.exists() && await far.exists()); await expect("every vehicle is accounted for, each that stayed with a reason", r.found === r.deleted + r.remaining + r.keptMine + r.keptAsked && r.left.every(x => x.why) && r.state === (r.remaining === 0 ? "verified" : "partial")); return true; } finally { for (const e of [a, b, spared, far]) await e.delete(); }' },
];
