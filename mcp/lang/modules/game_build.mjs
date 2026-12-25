// Which build of the game runs, and what Auteur can do on it.
import { dataReport } from '../../knowledge/build_data.mjs';

export const api = [
  { name: 'game.build', sig: 'game.build({ shift } = {})', returns: '{ build, known, described: [builds], on, of, off: [{ part, what, why }], parts, code: { routines, same, hooked, changed: [{ name, what, hooked }] }, data: { clips, scripts, "native-meta", "venues-seen": { build, same, note? } } }',
    required: ['build', 'known', 'on', 'of', 'off', 'data'], tags: ['build', 'version', 'update', 'patch', 'supported', 'new build', 'title update', 'signature', 'port'],
    summary: 'Which build of the game runs (the timestamp in its exe), whether Auteur has a description of it, and part by part what works: a part that needs the game\'s own code is on only when every address and field it needs is described for this build, and off says what is missing. Natives go by number and work on any build. code compares the described routines with the game\'s memory now, byte for byte; changed names those that differ; hooked: what stands there leads out of the game, so it is a hook (Auteur puts some of its own, when they are first needed); a change that is no hook is another matter. data says which build the clips and scripts on this machine were read from. shift moves the comparison by that many bytes, to see that it can fail.',
    example: 'const b = await game.build(); return b.known ? `${b.on} of ${b.of} parts` : b.off.map(p => p.part + ": " + p.why)' },
];

export function install({ op, GtaError }) {
  return { into: { game: {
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
    await expect('it is the build the addon reports, and it is described', b.known === true && b.build === st.build && b.described.includes(st.build));
    await expect('every part is on', b.of > 20 && b.on === b.of && b.off.length === 0);
    // Where pause.cpp, paint.cpp and hooks_mem.cpp put their own jumps, the last two only once they are needed. None but these may differ.
    const own = ['script_step', 'thread_turn', 'native_frame_count', 'paint_body_call', 'paint_body_after', 'paint_layer_call', 'vm_native_call', 'method_invoker_resolve', 'method_invoker_dispatch'];
    await expect("80 routines or more are compared with the game's memory, and each stands there but for Auteur's own hooks", b.code.routines >= 80 && b.code.same + b.code.changed.length === b.code.routines && b.code.changed.every(c => own.includes(c.name)));
    await expect('each of those leads out of the game, as a hook does', b.code.changed.every(c => c.hooked === true) && b.code.hooked === b.code.changed.length);
    await expect('the same comparison one byte further fits none', moved.code.routines === b.code.routines && moved.code.same === 0);
    await expect('the clips and scripts are of this build', b.data.clips.same === true && b.data.scripts.same === true);
    return true;` },
  { name: 'the simulator says it is no build of the game', in: ['sim'], code: `
    const b = await game.build();
    let refused = ''; try { await game.build({ shfit: 1 }) } catch (e) { refused = e.message }
    log(b.why, b.on + ' of ' + b.of);
    await expect('it is not described', b.known === false && b.why.length > 10);
    await expect('no part is on, and each says why', b.on === 0 && b.of > 20 && b.off.length === b.of && b.off.every(p => p.why.length > 10));
    await expect('an option that does not exist is refused', /no option shfit/.test(refused));
    return true;` },
];
