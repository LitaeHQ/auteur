// Putting a thing on something by words ("the table", "the roof of my car", "the ground"), and letting the game's own
// physics bring it to rest. The surface is what a probe from above really hits, not the top of a model box, and the
// answer says what the thing rests on after it came to rest.
export const api = [
  { name: 'place.on', sig: 'place.on(child, where, { spot: "centre" | "near" | [right, forward], heading, pitch, roll, rot, settle = true, radius = 15 } = {})',
    returns: '{ on: { what, model, entity, chosenFrom }, pos, gapM, tiltDeg, settled, movedM, state, reason? }', changes: 'moves the child', required: ['state', 'gapM'],
    tags: ['on the table', 'on top of', 'put on', 'on the roof', 'on the hood', 'on the floor', 'on the ground', 'on the counter', 'surface', 'lay down', 'set down', 'drop on', 'stand on'],
    summary: 'Put a thing on something, said in words or given as an entity or [x, y, z]: "the table", "the roof of my car", "the hood" (nearest vehicle), "the bench", "the ground" (in front of the player). The nearest object whose model name says that word is taken, among live objects and then the map\'s own furniture; on.chosenFrom says how many there were. The real surface is probed, the thing is set down on it and physics lets it come to rest. pitch, roll or rot set it down tilted (entity.turn): with settle: false it stays so, frozen. spot: "centre" | "near" (the edge near the player) | [right, forward] in metres from the centre. "verified" means it lies still within 5 cm of that surface and has not fallen off.',
    example: 'const t = await spawn.model("mint_kitchen_table_01a"); await t.freeze(true); const b = await spawn.model("prop_am_beer_aleusion_bottle_01a"); return await place.on(b, "the table")' },
  { name: 'place.settle',
    knows: [{ name: "dropped things hang", with: ['spawn.vehicle', 'spawn.model', 'Entity.push', 'Entity.gravity'], when: "'fall|'drop vehicle|thing|animal -'rain -'snow -'suspension -sleep -mission; detach thing|vehicle hold|'above|'over|'high|'air|'sky",
      say: 'What was made or held up in the air can be asleep: it stays hanging there, also after freeze(false). Wake it when it has to fall: place.settle(thing) lets go and waits until it lies, native.call("ACTIVATE_PHYSICS", thing) only wakes it. Then read its height: animals and people do not drop like things.' }],
    sig: 'place.settle(entity, { timeoutMs = 6000, freeze = false } = {})', returns: '{ settled, movedM, tiltDeg, restsOn: { kind, entity?, gapM } | null, pos, state, reason? }', changes: 'lets physics move the entity', required: ['state', 'settled'],
    tags: ['physics', 'gravity', 'fall', 'drop', 'come to rest', 'let go', 'unfreeze', 'stable', 'settle'],
    summary: 'Let go of a thing and wait until the game\'s physics has brought it to rest: how far it moved, how far it leans, and what it lies on. freeze: true fixes it there afterwards. "partial" when it is still moving after timeoutMs or lies on nothing that was found.',
    example: 'const p = await me.pos(); const cone = await spawn.model("prop_am_roadcone_01a", { at: [p[0] + 2, p[1], p[2] + 1] }); return await place.settle(cone)' },
];

const SAME = { table: 'table tbl desk', desk: 'desk table', chair: 'chair stool seat', seat: 'seat chair bench stool', bench: 'bench', counter: 'counter bar worktop', bar: 'bar counter', shelf: 'shelf shelves rack', couch: 'couch sofa', sofa: 'sofa couch', bed: 'bed', bin: 'bin trash dumpster', trash: 'trash bin dumpster', box: 'box crate', crate: 'crate box', wall: 'wall', fridge: 'fridge refrigerator' };
const GROUND = /^(?:ground|floor|street|road|pavement|sidewalk|sand|grass|beach)$/;
const VEHICLE = /^(?:car|vehicle|truck|van|bike|motorbike|motorcycle|boat|bus|taxi)$/;
// Where on a vehicle, as a share of its length from the middle.
const PARTS = { roof: -0.05, top: -0.05, hood: 0.34, bonnet: 0.34, trunk: -0.42, boot: -0.42, bed: -0.3 };
const FILLER = /\b(?:on|onto|top|of|the|a|an|my|his|her|their|that|this|nearest|closest|to)\b/g;

export function readPhrase(text) {
  const s = String(text).toLowerCase().replace(/[^a-z\s]/g, ' ');
  const of = s.match(/\b(roof|top|hood|bonnet|trunk|boot|bed)\b(?:\s+of\b)?/);
  const words = s.replace(FILLER, ' ').split(/\s+/).filter(Boolean);
  const part = of && of[1] !== 'top' ? of[1] : null;
  const rest = words.filter(w => w !== part);
  if (!rest.length && part && part !== 'bed') return { kind: 'vehicle', part };
  const noun = (part === 'bed' && !rest.length ? 'bed' : rest.at(-1)) || '';
  if (GROUND.test(noun)) return { kind: 'ground' };
  if (VEHICLE.test(noun)) return { kind: 'vehicle', part: part || 'roof' };
  return noun ? { kind: 'object', words: (SAME[noun] || noun).split(' '), noun } : null;
}

export function install(ctx) {
  const { GtaError, handleOf, call1, globals, me, round, sleep, entity } = ctx;
  const G = () => globals, r3 = v => v.map(n => round(n, 3));
  const tilt = frame => round(Math.acos(Math.max(-1, Math.min(1, frame.up[2]))) * 180 / Math.PI, 1);
  const names = n => String(n || '').toLowerCase().replace(/^.*\(|\)$/g, '').split(/[^a-z]+/);

  async function target(where, child, radius) {
    if (Array.isArray(where)) return { what: 'point', point: where };
    if (where && typeof where === 'object') return { what: 'entity', entity: where };
    const q = typeof where === 'string' ? readPhrase(where) : null;
    if (!q) throw new GtaError('place.on(child, where): an entity, [x, y, z], or words such as "the table", "the hood of my car", "the ground".');
    const p = await me.pos();
    if (q.kind === 'ground') {
      const h = (await me.heading()) * Math.PI / 180;
      return { what: 'ground', point: [p[0] - Math.sin(h) * 1.5, p[1] + Math.cos(h) * 1.5, p[2]] };
    }
    if (q.kind === 'vehicle') {
      const mine = await me.vehicle(), v = mine || (await G().world.vehicles(Math.max(radius, 30)))[0];
      if (!v) throw new GtaError(`place.on: no vehicle within ${Math.max(radius, 30)} m.`);
      return { what: `${q.part} of ${await v.name()}`, entity: v, along: PARTS[q.part] ?? 0 };
    }
    const own = await handleOf(child);
    const near = (await G().world.scan({ radius, kinds: 'objects' })).objects.filter(o => o.handle !== own && names(o.label || o.seen?.model).some(w => q.words.includes(w)));
    if (near.length) return { what: near[0].label, entity: near[0], chosenFrom: near.length };
    // The map's own furniture is not in the entity pools: its places are on file.
    const K = await ctx.know();
    const fixed = K ? (await G().facts.query('placement', { query: q.words[0], near: p, within: radius, limit: 5 }).catch(() => [])) : [];
    if (fixed.length) return { what: fixed[0].model || q.noun, point: fixed[0].pos, chosenFrom: fixed.length, map: true };
    throw new GtaError(`place.on: nothing called "${q.noun}" within ${radius} m (live objects and map placements). Pass an entity or [x, y, z], or a larger radius.`);
  }

  async function restsOn(e, box) {
    const low = Math.min(...box.corners.map(c => c[2])), c = box.centre;
    const hit = await G().world.raycast([c[0], c[1], c[2]], [c[0], c[1], low - 1], { ignore: e });
    return hit.hit ? { kind: hit.entityKind || 'map', ...(hit.entity ? { entity: hit.entity } : {}), gapM: round(low - hit.pos[2], 3), z: hit.pos[2] } : null;
  }

  async function settle(e, { timeoutMs = 6000, freeze = false } = {}) {
    e = entity(await handleOf(e));
    const from = await e.pos();
    await e.freeze(false);
    await call1('ACTIVATE_PHYSICS', e);
    const end = Date.now() + timeoutMs;
    let last = from, still = 0;
    // At rest: less than 4 mm between readings 120 ms apart, three times running.
    while (Date.now() < end && still < 3) {
      await sleep(120);
      const p = await e.pos();
      still = Math.hypot(p[0] - last[0], p[1] - last[1], p[2] - last[2]) < 0.004 ? still + 1 : 0;
      last = p;
    }
    const settled = still >= 3;
    if (freeze) await e.freeze(true);
    const box = await G().spatial.box(e), on = await restsOn(e, box);
    // A thing on its side has corners of its box below what it lies on: then the surface has to be within the box.
    const touches = !!on && on.gapM <= 0.05 && (on.gapM >= -0.05 || (tilt(box.frame) > 5 && on.z < box.centre[2]));
    return { settled, movedM: round(Math.hypot(...last.map((v, i) => v - from[i])), 3), tiltDeg: tilt(box.frame), restsOn: on && (({ z, ...o }) => o)(on), pos: r3(last), state: settled && touches ? 'verified' : 'partial',
      ...(settled ? touches ? {} : { reason: 'it lies still, but nothing was found right under its middle (it may lean on something)' } : { reason: `still moving after ${timeoutMs} ms` }) };
  }

  async function on(child, where, { spot = 'centre', heading, pitch, roll, rot, settle: fall = true, radius = 15 } = {}) {
    const turned = ctx.turning.read(Object.fromEntries(Object.entries({ heading, pitch, roll, rot }).filter(([, v]) => v !== undefined)), 'place.on');
    child = entity(await handleOf(child));
    const t = await target(where, child, radius);
    if (t.entity && await handleOf(t.entity) === child.handle) throw new GtaError('place.on: a thing can\'t be put on itself.');
    const box = t.entity ? await G().spatial.box(t.entity) : null;
    const f = box?.frame;
    let x, y, top, floor;
    if (box) {
      let [r, a] = Array.isArray(spot) ? spot : [0, (t.along || 0) * box.size[1]];
      if (spot === 'near') {
        const p = await me.pos(), d = [p[0] - box.centre[0], p[1] - box.centre[1]];
        const side = d[0] * f.right[0] + d[1] * f.right[1], ahead = d[0] * f.forward[0] + d[1] * f.forward[1];
        const k = 0.35 / Math.max(Math.abs(side) / box.size[0], Math.abs(ahead) / box.size[1], 1e-6);
        r = side * k; a = ahead * k;
      }
      x = box.centre[0] + f.right[0] * r + f.forward[0] * a; y = box.centre[1] + f.right[1] * r + f.forward[1] * a;
      top = Math.max(...box.corners.map(c => c[2])); floor = Math.min(...box.corners.map(c => c[2]));
    } else { [x, y, top] = t.point; floor = top - 2.5; top += t.map ? 1.2 : 0.6; }
    const hit = await G().world.raycast([x, y, top + 0.4], [x, y, floor - 0.2], { ignore: child });
    if (!hit.hit) throw new GtaError(`place.on: a probe down onto ${t.what} hit nothing${hit.collisionLoaded === false ? ' (the world there is not loaded)' : ' (it is open there: try another spot)'}.`);
    if (t.entity && (!hit.entity || hit.entity.handle !== await handleOf(t.entity))) throw new GtaError(`place.on: at that spot of ${t.what} the probe met ${hit.entityKind || 'the map'} instead: it is open or covered there. Give spot: [right, forward] in metres.`);
    await child.freeze(true);
    if (turned) await ctx.turning.turn(child, { ...turned, hold: true }, { call: 'place.on' }); else if (heading !== undefined) await child.setHeading(heading);
    const lowest = async () => { const b = await G().spatial.box(child); return { b, low: Math.min(...b.corners.map(c => c[2])) }; };
    const was = await lowest(), at = await child.pos();
    // The box's middle over the spot, its lowest corner on the surface.
    await child.setPos([at[0] + x - was.b.centre[0], at[1] + y - was.b.centre[1], at[2] + hit.pos[2] - was.low + 0.01]);
    const fell = fall ? await settle(child) : null;
    const now = await lowest(), gap = round(now.low - hit.pos[2], 3), off = Math.hypot(now.b.centre[0] - x, now.b.centre[1] - y);
    const under = await restsOn(child, now.b);
    const same = !t.entity || under?.entity?.handle === await handleOf(t.entity);
    // The box of a round thing that lies reaches below its side: what is under its middle says then that it lies there.
    const lies = gap < -0.05 && tilt(now.b.frame) > 5 && under && under.z < now.b.centre[2], good = (Math.abs(gap) <= 0.05 || lies) && (!fell || fell.settled) && same;
    return { on: { what: t.what, ...(t.entity ? { entity: t.entity } : {}), chosenFrom: t.chosenFrom ?? 1 }, pos: r3(await child.pos()), gapM: gap, tiltDeg: tilt(now.b.frame), settled: fell ? fell.settled : false, movedM: round(off, 3), state: good ? 'verified' : 'partial',
      ...(good ? {} : { reason: gap < -0.05 && !lies ? `it is ${Math.abs(gap)} m below that surface: it fell off or through` : !same ? 'it no longer lies over it' : fell && !fell.settled ? 'it is still moving' : `it is ${gap} m above the surface` }) };
  }
  return { into: { place: { on, settle } } };
}

export const checks = [
  { name: 'game: a bottle put on "the table" rests on its top, a road cone let go in the air falls to the ground, and one that is held does not', in: ['game'], changes: true, code: `
      const p = await me.pos(), made = [], low = async e => Math.min(...(await spatial.box(e)).corners.map(c => c[2])), top = async e => Math.max(...(await spatial.box(e)).corners.map(c => c[2]));
      try {
        const t = await spawn.model("mint_kitchen_table_01a", { at: [p[0] + 3, p[1] + 1, p[2]] }); made.push(t); await t.freeze(true);
        // Beside the table, not above it: a bottle that falls 3 m breaks, and a broken one is gone.
        const b = await spawn.model("prop_am_beer_aleusion_bottle_01a", { at: [p[0] + 3, p[1] - 0.6, p[2] - 0.8] }); made.push(b);
        const beside = await low(b) - await top(t), on = await place.on(b, "the table"); await sleep(500);
        const mid = (await spatial.box(b)).centre, tm = (await spatial.box(t)).centre, aside = Math.hypot(mid[0] - tm[0], mid[1] - tm[1]);
        // The table's own surface under the bottle, by a ray: this model's box reaches 23 cm above the board.
        const board = await world.raycast([mid[0], mid[1], await top(t) + 0.4], [mid[0], mid[1], await top(t) - 0.6], { ignore: b }), gap = await low(b) - board.pos?.[2];
        const c = await spawn.model("prop_am_roadcone_01a", { at: [p[0] - 2, p[1] + 1, p[2] + 1.5] }); made.push(c); await c.freeze(true);
        const h0 = (await c.pos())[2]; await sleep(700); const held = h0 - (await c.pos())[2];
        const fell = await place.settle(c), down = h0 - (await c.pos())[2], under = await world.raycast([(await c.pos())[0], (await c.pos())[1], await low(c) + 0.2], [(await c.pos())[0], (await c.pos())[1], await low(c) - 1], { ignore: c });
        let none = ""; try { await place.on(b, "the piano"); } catch (e) { none = e.message; }
        log({ beside, on, gap, board: board.entity?.handle === t.handle, aside, held, fell, down, under: under.pos, none });
        await expect("the bottle was below the top of the table before", beside < -0.2);
        await expect("it stands on the top, over the middle: " + gap.toFixed(3) + " m, " + aside.toFixed(2) + " m aside", on.state === "verified" && /table/.test(on.on.what) && board.hit && board.entity?.handle === t.handle && Math.abs(gap) < 0.03 && aside < 0.4);
        // The box of a cone that lies reaches into the ground past its round side.
        await expect("a held cone stays up, a cone let go falls and lies on what is under it", Math.abs(held) < 0.01 && fell.state === "verified" && down > 0.5 && Math.abs(fell.movedM - down) < 0.4 && under.hit && Math.abs(await low(c) - under.pos[2]) < (fell.tiltDeg < 10 ? 0.06 : 0.3));
        const lies = await place.on(c, "the table", { heading: 40, roll: 90 });
        await expect("a cone laid on its side on the table lies there: " + lies.tiltDeg + " degrees", lies.tiltDeg > 60 && lies.state === "verified");
        await expect("a thing that is not there is refused by name", /nothing called "piano"/.test(none));
        return true;
      } finally { for (const e of made) await e.delete(); }` },
  { name: 'game: a cone is put on the hood and then the roof of a car', in: ['game'], changes: true, code: `
      const car = await spawn.vehicle("dubsta", { inside: false }); let cone;
      try {
        await sleep(600);
        const p = await car.pos();
        cone = await spawn.model("prop_am_roadcone_01a", { at: [p[0], p[1], p[2] + 4] });
        const roof = await place.on(cone, car, { settle: false }), b = await spatial.box(car);
        const hood = await place.on(cone, car, { spot: [0, b.size[1] * 0.34], settle: false });
        log(roof, hood);
        return roof.state === "verified" && hood.state === "verified" && roof.pos[2] > hood.pos[2] + 0.1;
      } finally { if (cone) await cone.delete(); await car.delete(); }` },
];
