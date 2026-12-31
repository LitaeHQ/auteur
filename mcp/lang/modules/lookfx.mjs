// The look of the picture, the player's view, a whole outfit kept and put on anyone, items, and how full the world is.
export const api = [
  { name: 'world.look', sig: 'world.look(modifier, { strength = 1 } = {})  |  world.look({ variable: value })  |  world.look(null)  |  world.lookValue(variable)', returns: '{ modifier, strength, state }  |  { values, state }', changes: 'picture', tags: ['filter', 'colour grade', 'night vision', 'timecycle', 'exposure', 'brightness', 'bloom', 'fog', 'saturation', 'drunk', 'mood', 'postfx'],
    summary: 'Put a time-cycle look over the whole picture: one of the game\'s modifiers by name (such as "EquipmentNightVision") at a strength, or single variables held at a value every frame (names as in the timecycle files: postfx_exposure, light_dir_mult, ...), read back. null takes all of it off.',
    example: 'const v = await world.lookValue("postfx_exposure"); const r = await world.look({ postfx_exposure: v.value + 1 }); await shot(); await world.look(null); return r' },
  { name: 'cam.view', sig: 'cam.view()  |  cam.view("first" | "third" | "game")', returns: '{ view, before, state }', changes: 'camera', tags: ['first person', 'third person', 'fps view', 'point of view', 'pov'], summary: 'Which view the on-foot camera is in, or put the player in first or third person and hold it there; "game" gives it back.', example: 'await cam.view("first"); await shot(); return await cam.view("game")' },
  { name: 'looks.save', sig: 'looks.save(ped = me)  |  looks.put(ped, outfit)  |  looks.worn(ped = me)  |  looks.takeOff(ped, item)', returns: '{ outfit, pieces, colours? }  |  { pieces, changed, state, colours?, missing?, extra?, reason? }  |  { pieces: [{ item, category }] }', changes: 'outfit', tags: ['copy outfit', 'clone clothes', 'swap clothes', 'dress', 'wear their clothes', 'outfit', 'costume', 'save outfit'],
    summary: 'Keep everything a ped wears as an outfit and put it on any ped of a body it fits, the player included: every piece, those without a catalogue name too. Colours given with entity.color go with it (in colours). What save answers can be written to a file and put on another day: the outfit number is only good in the same game, the pieces always, and put uses what it needs. looks.worn lists the pieces, takeOff removes one.', example: 'const mine = await looks.save(me); const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00"); return await looks.put(p, mine)' },
  { name: 'Ped.items', sig: 'ped.items(item)  |  ped.giveItem(item, count = 1)', returns: '{ item, count, before?, state }', changes: 'inventory', tags: ['inventory', 'item', 'give item', 'armour', 'snack', 'consumable', 'how many'], summary: 'How many of an inventory item a ped carries, or give some through the game\'s own transaction and count again. item is a catalogue name or hash.', example: 'return await me.items("0x5875B5DC")' },
  { name: 'game.limits', sig: 'game.limits()', returns: '{ peds, vehicles, objects: { inWorld, capacity, ours, oursLimit } }', tags: ['how many can I spawn', 'capacity', 'pool', 'spawn limit', 'full', 'too many'], summary: 'How full the world is and how much of it is ours. A script can own about 120 peds and 98 vehicles, however empty the pools are: look here before spawning a crowd.', example: 'const l = await game.limits(); return l.peds.oursLimit - l.peds.ours' },
  { name: 'game.features', sig: 'game.features()', returns: '{ vicehook, works: [..], missing: { name: why } }', tags: ['supported', 'version', 'vicehook', 'works here', 'diagnose'], summary: 'What the running ViceHook can do in this game build, function by function, with the reason for each that cannot.', example: 'return Object.keys((await game.features()).missing)' },
];
export function install(ctx) {
  const { op, handleOf, me, GtaError, call1, sleep, req, E } = ctx;
  // What somebody wears against a kept list of items: what is missing, and what is on beside it.
  const differs = async (entity, kept) => {
    const on = ((await op('outfit', { do: 'worn', entity })).pieces ?? []).map(p => p.item), missing = kept.filter(i => !on.includes(i)), extra = on.filter(i => !kept.includes(i));
    return { missing, extra, any: missing.length + extra.length > 0 };
  };
  // A kept outfit, piece by piece. One piece can push out another, so what is missing after the first round is asked for once more.
  async function pieceByPiece(entity, kept) {
    const why = new Map();
    let d = await differs(entity, kept);
    for (let round = 0; round < 2 && d.any; round++) {
      for (const item of d.missing) { const r = await ctx.putOn(entity, item); if (r.state !== 'verified') why.set(item, r.why); }
      d = await differs(entity, kept);
      for (const item of d.extra) await req('metaped.remove', { ped: entity, item }).catch(e => why.set(item, e.message));
      d = await differs(entity, kept);
    }
    const on = kept.length - d.missing.length;
    return { pieces: on, changed: true, state: !d.any ? 'verified' : on ? 'partial' : 'failed', ...(d.any && { missing: d.missing, extra: d.extra, reason: `${on} of ${kept.length} pieces are on${d.extra.length ? `, and ${d.extra.length} others stayed` : ''}: ${[...new Set([...why.values()].filter(Boolean))].join('; ') || 'the game does not wear the rest on this body'}` }) };
  }
  let worn = null;  // the look put on last, to put it back when the next one does not exist
  return { into: {
    world: {
      async look(what, { strength = 1 } = {}) {
        if (what === null) worn = null;
        if (what === null) return await op('look.timecycle', { clear: true });
        if (typeof what === 'string') {
          const put = name => op('look.timecycle', { modifier: name.what, strength: name.strength }, { timeout: 8000 }), index = async () => Number(await call1('GET_TIMECYCLE_MODIFIER_INDEX'));
          const was = await index(), want = { what, strength };
          let r = await put(want);
          await sleep(60);
          // With a look on already the game says nothing about a name it does not know, and the old one stays: without one it does.
          if (was >= 0 && await index() === was && worn?.what !== what) {
            await op('look.timecycle', { clear: true }); await sleep(60);
            try { r = await put(want); } catch (e) { if (worn) await put(worn).catch(() => {}); throw e; }
          }
          worn = want;
          return { ...r, name: what };
        }
        if (!what || typeof what !== 'object' || !Object.keys(what).length) throw new GtaError('world.look("modifier") or world.look({ postfx_exposure: 1 }).');
        const values = {};
        for (const [k, v] of Object.entries(what)) values[k] = await op('look.timecycle', { var: k, ...(v === null ? { reset: true } : { value: v }) }, { timeout: 8000 });
        return { values, state: Object.values(values).every(v => v.state === 'verified') ? 'verified' : 'partial' };
      },
      async lookValue(name) { return await op('look.timecycle', { var: name }); },
    },
    cam: { async view(view) { return await op('look.view', view ? { view } : {}, { timeout: 8000 }); } },
    looks: {
      // The game's number for an outfit is gone with the game. The pieces are kept beside it, so a look also goes on another day.
      async save(ped = me) {
        const h = await handleOf(ped), [r, colours, on] = await Promise.all([op('outfit', { do: 'save', entity: h }), ctx.dyes.of(h), op('outfit', { do: 'worn', entity: h }).catch(() => null)]);
        return { ...r, ...(on?.pieces?.length ? { pieces: on.pieces } : {}), ...(colours.length ? { colours } : {}) };
      },
      async put(ped, outfit) {
        const h = await handleOf(ped), kept = typeof outfit === 'object' && outfit?.pieces?.length ? outfit.pieces.map(p => p.item) : null, dyed = [];
        const ask = op('outfit', { do: 'apply', entity: h, outfit: typeof outfit === 'object' ? outfit?.outfit : outfit }, { timeout: 16000 });
        let r = kept ? await ask.catch(e => ({ state: 'failed', reason: e.message })) : await ask;
        // A number of an earlier game can be another outfit by now: what counts is what is on.
        if (kept && (await differs(h, kept)).any) r = await pieceByPiece(h, kept);
        for (const c of outfit?.colours ?? []) dyed.push(await ctx.dyes.put(new ctx.Ped(h), c));
        return dyed.length ? { ...r, colours: dyed.map(d => ({ asked: d.asked, state: d.state, ...(d.reason ? { reason: d.reason } : {}) })) } : r;
      },
      async worn(ped = me) { return await op('outfit', { do: 'worn', entity: await handleOf(ped) }); },
      async takeOff(ped, item) { return await op('outfit', { do: 'remove', entity: await handleOf(ped), item }, { timeout: 8000 }); },
    },
    Ped: {
      async items(item) {
        await E.unheard(ctx.log, 'ped.items', item, ['weapon', 'clothing']);
        const r = await op('item', { entity: await handleOf(this), item });
        // The game counts a carried weapon as none of that item: whether they have it is asked the weapon way.
        if (r.count === 0 && /^0x[0-9a-f]{8}$/i.test(String(r.item)) && await call1('HAS_PED_GOT_WEAPON', this, parseInt(r.item, 16), 0, false).catch(() => false)) return { ...r, count: 1, weapon: true };
        return r;
      },
      async giveItem(item, count = 1) { return await op('item', { entity: await handleOf(this), item, give: count }, { timeout: 14000 }); },
    },
    game: { async limits() { return await op('limits', {}); }, async features() { return await op('host.features', {}); } },
  } };
}
export const checks = [
  { name: 'game: exposure is raised, read back and given back', in: ['game'], changes: true, code: 'const v = await world.lookValue("postfx_exposure"); const r = await world.look({ postfx_exposure: v.value + 0.5 }); await world.look(null); await sleep(200); const b = await world.lookValue("postfx_exposure"); let bad = ""; try { await world.lookValue("no_such_variable") } catch (e) { bad = e.message } log(v, r, b, bad); return r.state === "verified" && Math.abs(b.value - v.value) < 0.3 && /no variable/.test(bad)' },
  { name: 'game: an outfit is kept and put on someone else', in: ['game'], changes: true, code: 'const a = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { hold: true }); const b = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { hold: true }); try { const o = await looks.save(a); const r = await looks.put(b, o); const wa = (await looks.worn(a)).pieces.map(p => p.item).sort(), wb = (await looks.worn(b)).pieces.map(p => p.item).sort(); log(o, r, wa.length, wb.length); return r.state === "verified" && wa.length > 0 && wa.join() === wb.join() } finally { await a.delete(); await b.delete(); }' },
  { name: 'an outfit kept on another day goes on by its pieces', in: ['game', 'sim'], changes: true, code: 'const [a, b] = [await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { hold: true }), await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { hold: true })]; try { const ids = async p => (await looks.worn(p)).pieces.map(x => x.item).sort().join(); const kept = JSON.parse(JSON.stringify(await looks.save(a))), want = await ids(a); for (const x of (await looks.worn(b)).pieces.slice(-2)) await looks.takeOff(b, x.item); const less = await ids(b); const r = await looks.put(b, { ...kept, outfit: "0x00000001" }); log(r, want, less, await ids(b)); return r.state === "verified" && less !== want && await ids(b) === want } finally { await a.delete(); await b.delete(); }' },
  { name: 'game: the view goes to first person and back', in: ['game'], changes: true, code: `const head = async () => { const [e, b] = await Promise.all([native.GET_FINAL_RENDERED_CAM_COORD(), me.bone("SKEL_Head")]); return Math.hypot(...e.map((v, i) => v - b.pos[i])); };
      const was = await cam.view(), h0 = await head();
      try {
        const a = await cam.view("first"); await sleep(600); const h1 = await head(), c = await cam.view("third"); await sleep(600); const h2 = await head(), b = await cam.view("game"); await sleep(400); const now = await cam.view();
        log(was, h0, a, h1, c, h2, b, now);
        await expect("it starts in third person, away from the head: " + h0.toFixed(2) + " m", h0 > 1);
        await expect("in first person the picture is taken at the head: " + h1.toFixed(2) + " m", a.view === "first" && a.state === "verified" && h1 < 0.4);
        await expect("in third person it is behind them again: " + h2.toFixed(2) + " m", c.view === "third" && c.state === "verified" && h2 > 1);
        await expect("given back, the view is the one it was", now.view === was.view);
        return true;
      } finally { await cam.view("game"); }` },
  { name: 'game: limits and features are told', in: ['game'], code: 'const l = await game.limits(), f = await game.features(); log(l, f.vicehook, f.missing); return l.peds.capacity > 100 && l.vehicles.inWorld >= 0 && f.works.length > 40' },
];
