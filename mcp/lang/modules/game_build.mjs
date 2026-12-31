// Which build of the game runs, and what Auteur can do on it.
import { adapt, learnPrints, whatChanged } from '../../adapt.mjs';
import { dataReport } from '../../knowledge/build_data.mjs';

export const api = [
  { name: 'game.build', sig: 'game.build({ shift: number } = {})', returns: '{ build, known, described: [builds], on, of, off: [{ part, what, why }], parts, code: { routines, same, hooked, changed: [{ name, what, hooked }] }, data: { clips, scripts, "native-meta", "venues-seen": { build, same, note? } } }',
    required: ['build', 'known', 'on', 'of', 'off', 'data'], tags: ['build', 'version', 'update', 'patch', 'supported', 'new build', 'title update', 'signature', 'port'],
    summary: 'Which build of the game runs (the timestamp in its exe), whether Auteur has a description of it, and part by part what works: a part that needs the game\'s own code is on only when every address and field it needs is described for this build, and off says what is missing. Natives go by number and work on any build. code compares the described routines with the game\'s memory now, byte for byte; changed names those that differ; hooked: what stands there leads out of the game, so it is a hook (Auteur puts some of its own, when they are first needed); a change that is no hook is another matter. data says which build the clips and scripts on this machine were read from. shift moves the comparison by that many bytes, to see that it can fail.',
    example: 'const b = await game.build(); return b.known ? `${b.on} of ${b.of} parts` : b.off.map(p => p.part + ": " + p.why)' },
  { name: 'game.adapt', sig: 'game.adapt({ again = false, retry = false, exe, prepare = false } = {})', returns: '{ state: "known"|"adapted"|"partial"|"failed"|"prepared", build, from: "addon"|"file", on, of, off: [{ part, why }], found: { addresses, fields, natives }, changed, next, steps, ms }',
    required: ['state', 'build'], changes: 'addon', tags: ['game was updated', 'after an update', 'new build', 'stopped working', 'unsupported after patch', 'title update', 'port', 'repair', 'launcher update', 'vicehook update', 'natives missing', 'addresses'],
    summary: 'After an update of the game: makes Auteur work with it again, in one call and without a compiler (about half a minute; give the script timeout_s 180). It reads the game\'s own program on this computer, finds the addresses, structures and natives Auteur needs with fingerprints of the build before, gives them to the addon in the running game, and says part by part what is on. A thing that is not found, or whose structure is not shown to be the same, keeps its part off: nothing is guessed. The addon checks every address against the game\'s code before it uses it. A part on trial that was in use when the game ended stays off; retry: true tries it again. again: true searches anew. exe names the game\'s program when it is not found. Where Auteur knows the build it does nothing ("known"). changed says which of the three was updated: the game, ViceHook, or the program that runs the game. The fingerprints are taken by themselves while a known build runs; prepare: true takes them now.',
    example: 'const a = await game.adapt(); return { state: a.state, on: `${a.on} of ${a.of}`, off: a.off, next: a.next }' },
];

export function install({ E, s, op, GtaError, globals }) {
  // Offsets the search in the code cannot find, read off the running game: somebody gets a gun and a number of rounds, and the
  // gun's object is looked through for them; some things are measured. Only what fits every time and is the
  // only one that does is taken.
  async function readLive(names) {
    s.h = await E.hello(); s.offline = null;  // this session began without the natives' table
    const { me, spawn, native, sleep } = globals, out = {}, made = [], fits = {}, why = [];
    const keep = (name, list) => { const now = new Set(list); fits[name] = fits[name] ? { n: fits[name].n + 1, at: fits[name].at.filter(x => now.has(x)) } : { n: 1, at: [...now] }; };
    const here = await me.pos();
    try {
      if (names.some(n => n.startsWith('weapon_'))) for (const [i, gun, rounds] of [[0, 'carbine rifle', [53, 157, 71, 211]], [1, 'pump shotgun', [37, 23]], [2, 'smg', [47, 131, 59, 113]]]) try {
        const who = await spawn.ped('man', { at: [here[0] + 3 + 2 * i, here[1] + 3, here[2]] });
        made.push(who);
        const given = await who.give(gun), seen = async total => await op('build.live', { what: 'gun', entity: String(who.handle), kind: Number(given.hash), total });
        // Carried is not enough: the game makes the thing itself only when it is taken in the hand, a moment later.
        for (let i = 0; i < 25 && !(await seen(0)).guns.length; i++) await sleep(200);
        for (const total of rounds) {
          await native.SET_PED_AMMO_BY_TYPE(who, (await who.ammo(given.hash)).type, total, 0);
          await sleep(400);
          const has = await who.ammo(given.hash);
          const v = await seen(has.count);
          if (!v.guns.length) { why.push(`the gun (${gun}): not in the hand`); break; }  // it says nothing
          for (const f of ['weapon_hash', 'weapon_ammo', 'weapon_record', 'weapon_owner']) keep(f, v.guns.flatMap(g => g[f]));
        }
      } catch (e) { why.push(`the gun (${gun}): ${e.message}`); }
      if (names.includes('draw_radius')) for (const [i, model] of ['prop_am_con_crate_01a', 'prop_am_bench_15a', 'prop_am_con_crate_01a'].entries()) try {
        const thing = await spawn.model(model, { at: [here[0] - 4 - 3 * i, here[1] + 6, here[2]] });
        made.push(thing);
        const v = await thing.viewBox(), { min, max } = v.box ?? v.model;
        keep('draw_radius', (await op('build.live', { what: 'radius', entity: String(thing.handle), metres: Math.hypot(...max.map((x, k) => x - min[k])) / 2 })).draw_radius);
      } catch (e) { why.push(`the size it is drawn at (${model}): ${e.message}`); }
    } finally { for (const x of made) await x.delete().catch(() => {}); }
    for (const name of names) {
      const f = fits[name];
      if (f && f.at.length === 1 && f.n >= (name === 'draw_radius' ? 2 : 4)) out[name] = f.at[0]; else if (f) why.push(`${name}: ${f.at.length ? `${f.at.length} places fit` : 'no place fits every time'}`);
    }
    return why.length ? { ...out, why: why.join('; ') } : out;
  }
  const offOf = parts => parts.parts.filter(p => !p.on).map(({ on, ...p }) => p);

  return { into: { game: {
    async adapt(q = {}) {
      const takes = ['again', 'retry', 'exe', 'prepare'], unknown = Object.keys(q ?? {}).filter(k => !takes.includes(k));
      if (unknown.length) throw new GtaError(`game.adapt has no option ${unknown.join(', ')}. Options: ${takes.join(', ')}.`);
      const closed = s.offline && !s.offline.unknownBuild ? s.offline : null;
      if (closed) throw closed;
      const bridge = E.bridge, before = E.updated;
      let r;
      try {
        if (q.prepare) { const p = await learnPrints(bridge, { exe: q.exe ?? null }); return { state: ['taken', 'there'].includes(p.state) ? 'prepared' : 'failed', build: bridge.hello.game_build, ...(p.why ? { why: p.why } : {}), ...(p.functions ? { functions: p.functions } : {}) }; }
        r = await adapt(bridge, { again: !!q.again, retry: !!q.retry, exe: q.exe ?? null, learnLive: readLive });
      } catch (e) { throw new GtaError(`game.adapt: ${e.message}`); }
      s.h = await E.hello(); s.offline = null;
      const { parts } = r, off = offOf(parts), now = whatChanged(s.h, (await op('build.source')), parts, { remember: false });
      return {
        state: r.state === 'adapted' && off.length ? 'partial' : r.state, build: r.build, from: r.from, on: parts.on, of: parts.of, off, ...(r.why ? { why: r.why } : {}),
        ...(r.made ? { found: { addresses: r.made.addresses, fields: r.made.fields, ...(r.made.natives ? { natives: r.made.natives.found } : {}), searchedWith: r.made.from, missing: r.made.missing } } : {}),
        changed: before?.changed ?? [], data: dataReport(r.build), next: [before?.words.join(' '), now.next].filter(Boolean).join(' ') || null, steps: r.steps, ...(r.ms ? { ms: r.ms } : {}),
      };
    },
    async build(q = {}) {
      const unknown = Object.keys(q ?? {}).filter(k => k !== 'shift');
      if (unknown.length) throw new GtaError(`game.build has no option ${unknown.join(', ')}. Options: shift.`);
      if (q.shift !== undefined && !Number.isInteger(q.shift)) throw new GtaError('game.build: shift is a whole number of bytes.');
      const v = await op('build.parts', q.shift ? { shift: q.shift } : {});
      return { ...v, off: v.parts.filter(p => !p.on).map(({ on, ...p }) => p), data: dataReport(v.build) };
    },
  } } };
}

export const checks = [
  { name: 'game: this build is described, every part is on, and the described routines stand in its memory', in: ['game'], code: `
    const st = await game.status(), b = await game.build(), moved = await game.build({ shift: 1 });
    log(b.build, b.on + ' of ' + b.of, JSON.stringify(b.code), 'shifted by a byte', moved.code.same, 'off', JSON.stringify(b.off), JSON.stringify(b.data.clips), JSON.stringify(b.data.scripts));
    await expect('it is the build the addon reports, and it is described', b.known === true && b.build === st.build && (b.from === 'file' || b.described.includes(st.build)));
    await expect('every part is on', b.of > 20 && b.on === b.of && b.off.length === 0);
    // Where pause.cpp, paint.cpp, hooks_mem.cpp, pose.cpp and store_swap.cpp put their own jumps, all but the first only once they are needed. None but these may differ.
    const own = ['script_step', 'thread_turn', 'native_frame_count', 'paint_body_call', 'paint_body_after', 'paint_layer_call', 'vm_native_call', 'method_invoker_resolve', 'method_invoker_dispatch', 'pose_publish', 'store_order', 'store_orders', 'store_read', 'style_pack', 'expressions_job', 'native_auto_save'];
    await expect("80 routines or more are compared with the game's memory, and each stands there but for Auteur's own hooks", b.code.routines >= 80 && b.code.same + b.code.changed.length === b.code.routines && b.code.changed.every(c => own.includes(c.name)));
    await expect('each of those leads out of the game, as a hook does', b.code.changed.every(c => c.hooked === true) && b.code.hooked === b.code.changed.length);
    await expect('the same comparison one byte further fits none', moved.code.routines === b.code.routines && moved.code.same === 0);
    await expect('the clips and scripts are of this build', b.data.clips.same === true && b.data.scripts.same === true);
    return true;` },
  { name: 'game: game.adapt() leaves a build it knows as it is', in: ['game'], code: `
    const a = await game.adapt(), b = await game.build(); log(a.state, a.build, a.on + ' of ' + a.of, a.next);
    return a.state === 'known' && a.build === b.build && b.on === b.of` },
  { name: 'game: how much people suspect the player is read from the game, and the stealth level is set and read back', in: ['game'], changes: true, code: `
    const s = await world.suspicion(), v = s.value ?? s;
    log('tracked', v.trackedCount, 'any', v.anySuspicious, JSON.stringify(s.verification ?? null));
    await expect("the list comes from the game's own tracker", s.state === 'verified' && Number.isInteger(v.trackedCount) && Array.isArray(v.tracked));
    const of = r => ({ state: r.state, ...(r.value ?? r) }), up = of(await world.setStealth(3)), back = of(await world.setStealth(up.previous ?? 0));
    log(up.state, up.previous, '->', up.readback, '->', back.readback);
    await expect('the level stands in the game after it was set', up.state === 'verified' && up.readback === 3 && back.previous === 3 && back.readback === (up.previous ?? 0));
    return true;` },
  { name: 'the simulator says it is no build of the game', in: ['sim'], code: `
    const b = await game.build();
    let refused = ''; try { await game.build({ shfit: 1 }) } catch (e) { refused = e.message }
    log(b.why, b.on + ' of ' + b.of);
    await expect('it is not described', b.known === false && b.why.length > 10);
    await expect('no part is on, and each says why', b.on === 0 && b.of > 20 && b.off.length === b.of && b.off.every(p => p.why.length > 10));
    await expect('an option that does not exist is refused', /no option .?shfit/.test(refused));
    return true;` },
];
