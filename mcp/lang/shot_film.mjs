// film.take with several shots: one description holds the people, the light, every shot and how they are cut. Each shot is filmed by
// shot_takes.mjs as if it had been given alone, and film.cut makes them one film; here is what lies between.
//   readFilm   what an agent wrote -> the shots, each with all it needs, and what the cut is told
//   changesOf  two such descriptions -> what film.cut has to change in the film of the first
import fs from 'node:fs';
import path from 'node:path';
import { FORMAT, nextName, OPTIONS, planBeside, readCut } from './cut_plan.mjs';
import { SHOT, ShotError } from './shot_plan.mjs';

const isThing = x => !!x && typeof x === 'object' && !Array.isArray(x);
const wrong = text => { throw new ShotError(text); };
const list = v => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const pick = (o, names) => Object.fromEntries(names.filter(k => o[k] !== undefined).map(k => [k, o[k]]));
// What stands beside shots and holds for each that says nothing else, what is said of the whole film, and what the cut does with one shot.
const EVERY = ['seconds', 'fps', 'world', 'actors', 'time', 'weather', 'values', 'spline', 'hud'];
const WHOLE = OPTIONS.filter(k => !['out', 'sheet', 'attach', 'dryRun', 'fps'].includes(k));
const CUT = ['join', 'title', 'subtitle', 'speed', 'volume', 'soundIn', 'soundOut', 'fit', 'bars', 'zoom', 'focus', 'crop', 'grade', 'intended'];
export const FILM = [...new Set(['shots', ...EVERY, ...WHOLE])];
const only = (o, names, where) => { const other = Object.keys(o).filter(k => !names.includes(k)); if (other.length) wrong(`${where} has no ${other.join(', ')}: it takes ${names.join(', ')}`); };

export function readFilm(desc) {
  only(desc, FILM, 'a film of several shots');
  if (!Array.isArray(desc.shots) || !desc.shots.length) wrong('shots is a list: [{ name, seconds, camera, actors, ... }, ...]');
  const known = list(desc.actors), names = known.map(a => a?.name).filter(Boolean);
  const shots = desc.shots.map((x, i) => {
    if (!isThing(x)) wrong(`shots[${i}] is a shot: { name, seconds, camera, actors, ... }`);
    const name = x.name ?? `shot ${i + 1}`, where = `shots[${i}] (${name})`;
    if (typeof name !== 'string' || !name.trim() || /^\d+$/.test(name)) wrong(`shots[${i}]: name is a word, such as "arrival"`);
    // A card, or a clip that is there: nothing to film.
    if (x.color !== undefined || x.clip !== undefined) return { name, where, cut: { ...x, name } };
    only(x, ['name', ...SHOT, ...CUT], where);
    // Somebody named in the film is only named in a shot.
    const actors = x.actors === undefined ? known.filter(a => a?.do || a?.start || a?.keys || a?.bones || a?.face) : list(x.actors).map(a => {
      if (!isThing(a) || a.who !== undefined) return a;
      const of = known.find(k => k.name !== undefined && k.name === a.name);
      if (!of) wrong(`${where}: ${JSON.stringify(a.name ?? null)} is nobody of the film's actors${names.length ? ` (${names.join(', ')})` : ''}: give who, or put { who, name } in actors beside shots`);
      return { who: of.who, ...(of.start !== undefined && a.keys === undefined && a.pos === undefined ? { start: of.start } : {}), ...a };
    });
    const shot = { ...pick(desc, EVERY), ...pick(x, SHOT), ...(actors.length ? { actors } : {}) };
    if (!actors.length) delete shot.actors;
    if (x.frames !== undefined) delete shot.seconds;
    return { name, where, shot, cut: { ...pick(x, CUT), name } };
  });
  const twice = shots.find((x, i) => shots.findIndex(y => y.name === x.name) !== i);
  if (twice) wrong(`two shots are called ${JSON.stringify(twice.name)}: each has a name of its own`);
  const whole = pick(desc, WHOLE);
  // What the cut would refuse is known before anything is filmed.
  try { readCut(shots.map(x => (x.shot ? { ...x.cut, clip: 'shot.mp4' } : x.cut)), whole); } catch (e) { if (e.constructor?.name === 'CutError') wrong(e.message); throw e; }
  return { shots, whole };
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
// Who is who in a description that was written down ({ $entity: handle }): handle -> the name they act under.
export function namesIn(v, out = new Map()) {
  if (Array.isArray(v)) v.forEach(x => namesIn(x, out));
  else if (isThing(v)) { if (typeof v.who?.$entity === 'string' && typeof v.name === 'string') out.set(v.who.$entity, v.name); Object.values(v).forEach(x => namesIn(x, out)); }
  return out;
}
// The same with names in the place of handles: on another day the clerk is somebody else and still the clerk.
const byName = (v, names) => (Array.isArray(v) ? v.map(x => byName(x, names)) : !isThing(v) ? v : typeof v.$entity === 'string' ? { $entity: names.get(v.$entity) ?? v.$entity } : Object.fromEntries(Object.entries(v).map(([k, x]) => [k, byName(x, names)])));
// before, now: { shots: [{ name, cut }], whole }. null: other shots or another order, which is a new cut.
export function changesOf(before, now) {
  if (!same(before.shots.map(x => x.name), now.shots.map(x => x.name))) return null;
  const diff = (a, b) => Object.fromEntries([...new Set([...Object.keys(a), ...Object.keys(b)])].filter(k => !same(a[k], b[k])).map(k => [k, b[k] ?? null]));
  const clips = Object.fromEntries(now.shots.map((x, i) => [x.name, diff(before.shots[i].cut, x.cut)]).filter(([, d]) => Object.keys(d).length));
  return { ...diff(before.whole, now.whole), ...(Object.keys(clips).length ? { clips } : {}) };
}

const TAKE = ['from', 'again', 'way', 'final', 'sound', 'out', 'maxWidth', 'format', 'quality', 'sheet', 'attach', 'settle', 'maxSettle'];
export function filmShots(ctx, { cap, json, fail, one, packed, unpacked }) {
  const { s, GtaError, globals, log, Ped } = ctx, r2 = v => Math.round(v * 100) / 100;
  const read = desc => { try { return readFilm(desc); } catch (e) { if (e instanceof ShotError) fail('film.take', e.message); throw e; } };
  const at = async (x, f) => { try { return await f(); } catch (e) { if (e instanceof GtaError) throw new GtaError(`film.take: ${x.where}: ${e.message.replace(/^film\.take: /, '')}`); throw e; } };
  const beside = file => file.replace(/\.mp4$/i, '.shots.json');
  const folderOf = name => name.trim().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').toLowerCase() || 'shot';
  // The film of an earlier call: its answer, its file, or its folder (the newest film in it).
  function find(what, call, must = true) {
    let file = String(what?.path ?? what?.dir ?? what);
    if (fs.statSync(file, { throwIfNoEntry: false })?.isDirectory()) file = fs.readdirSync(file).filter(f => f.endsWith('.shots.json')).map(f => path.join(file, f)).sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0] ?? file;
    const had = json(/\.shots\.json$/i.test(file) ? file : beside(path.resolve(file)));
    if (had?.desc?.shots) return had;
    return must ? fail(call, `${file} is no film of several shots: from is what film.take answered for one, or its file`) : null;
  }
  const isSame = (had, x, final, names) => { const o = had?.shots.find(q => q.name === x.name); return !!o?.dir && fs.existsSync(path.join(o.dir, 'report.json')) && same(byName(o.desc, namesIn(had.desc)), byName(packed(x.shot), names)) && (!final || o.way === 'exact'); };

  // Everybody of a film by name, once.
  const castOf = (desc, shots) => new Map([...list(desc.actors), ...shots.flatMap(x => list(x.shot?.actors))].filter(a => a?.name && a.who instanceof Ped).map(a => [a.name, a.who]));
  // How they look goes with the film: whoever takes a part over on another day gets the clothes of it.
  async function dress(cast, had) {
    const was = new Map([...namesIn(had?.desc)].map(([h, n]) => [n, h])), looks = {}, notes = [];
    for (const [name, who] of cast) {
      const old = had?.looks?.[name];
      if (old && was.get(name) !== who.handle) {
        const r = await Promise.resolve(globals.looks.put(who, old)).catch(e => ({ state: 'failed', reason: e.message }));
        if (r?.state === 'failed' || r?.state === 'partial') notes.push(`${name} is somebody else than in the film and ${r.state === 'failed' ? 'could not be given the clothes of before' : 'has only part of the clothes of before'}: ${r.reason}`); else log(`film.take: ${name} is somebody else now and has the clothes of before.`);
      }
      const now = await Promise.resolve(globals.looks?.save(who)).catch(() => null);
      if (now?.outfit || now?.pieces) looks[name] = { outfit: now.outfit, ...(now.pieces ? { pieces: now.pieces } : {}), ...(now.colours ? { colours: now.colours } : {}) };
    }
    return { looks, notes };
  }

  async function take(desc, opts = {}) {
    const t0 = Date.now(), other = Object.keys(opts).filter(k => !TAKE.includes(k));
    if (other.length) fail('film.take', `a film of several shots has no option ${other.join(', ')}: it takes ${TAKE.join(', ')}`);
    const { from, again, out, sheet, attach, ...each } = opts, { shots, whole } = read(desc);
    if (each.way === 'rehearse') return rehearse(desc);
    if (each.sound !== undefined && typeof each.sound !== 'boolean') fail('film.take', 'sound is true or false for several shots; a sound of its own is sounds or music beside shots');
    const had = from === undefined ? null : find(from, 'film.take'), anew = list(again), lost = anew.find(n => !shots.some(x => x.name === n && x.shot));
    if (lost !== undefined) fail('film.take', `again: no shot is called ${JSON.stringify(lost)}: ${shots.filter(x => x.shot).map(x => x.name).join(', ')}`);
    if (anew.length && !had) fail('film.take', 'again goes with from: the film whose shots are to be filmed again');
    const keep = new Map(shots.filter(x => x.shot && had && !anew.includes(x.name) && isSame(had, x, each.final, namesIn(packed(desc)))).map(x => [x.name, had.shots.find(o => o.name === x.name)]));
    // A mistake in the last shot is told before the first is filmed.
    for (const x of shots) if (x.shot && !keep.has(x.name)) await at(x, () => one.plan(x.shot));
    const dir = path.resolve(String(out ?? (had ? path.dirname(had.path ?? had.file) : cap.outPath(`film-${cap.stamp()}`))));
    const made = [], { looks, notes } = await dress(castOf(desc, shots), had);
    fs.mkdirSync(path.join(dir, 'shots'), { recursive: true });
    // A film that was cut off goes on under its own name. What is filmed is written down after every shot, so no minute of it is lost.
    const goesOn = had && !had.path && path.dirname(had.file) === dir;
    let file = goesOn ? had.file : path.join(dir, 'film.mp4');
    if (!goesOn) while (fs.existsSync(file) || fs.existsSync(beside(file))) file = nextName(file, f => fs.existsSync(f) || fs.existsSync(beside(f)));
    const note = x => fs.writeFileSync(beside(file), JSON.stringify({ path: null, file, desc: packed(desc), looks, shots: made, ...x }, null, 1));
    log(`film.take: the shots go to ${path.join(dir, 'shots')}. Should this script end before the film is there, film.take(film, { from: ${JSON.stringify(dir)} }) goes on with those that are filmed.`);
    if (keep.size) log(`film.take: ${[...keep.keys()].join(', ')} ${keep.size > 1 ? 'are' : 'is'} as before and not filmed again.`);
    for (const x of shots) {
      if (!x.shot) { made.push({ name: x.name }); continue; }
      const old = had?.shots.find(o => o.name === x.name), kept = keep.get(x.name);
      if (kept) { made.push({ ...kept, kept: true }); continue; }
      let to = path.join(dir, 'shots', folderOf(x.name));
      for (let n = 2; fs.existsSync(to) || fs.existsSync(`${to}-sound`) || fs.existsSync(`${to}-exact`); n++) to = path.join(dir, 'shots', `${folderOf(x.name)}-${n}`);
      log(`film.take: ${x.name} (${made.length + 1} of ${shots.length}).`);
      // Only the frames that changed, where the shot of before was filmed frame by frame.
      const go = old?.way === 'exact' && !anew.includes(x.name) && each.way === undefined, r = await at(x, () => one.take(x.shot, go ? { from: old.dir, out: to, attach: false, ...pick(each, ['sound', 'quality']) } : { ...(each.final ? {} : { maxWidth: 1920 }), ...each, out: to, sheet: false, attach: false }));
      made.push({ name: x.name, state: r.state, way: r.way, why: r.why, video: r.video, dir: r.dir, seconds: r.seconds, problems: r.problems, ...(r.warnings ? { warnings: r.warnings } : {}), ...(r.reason ? { reason: r.reason } : {}), tookS: r.tookS, ...(r.again ? { again: r.again } : {}), desc: packed(x.shot) });
      if (!r.video) break;
      note({ before: had?.path ?? had?.before });
    }
    const way = [...new Set(made.map(x => x.way).filter(Boolean))].join(' and ') || 'none';
    const failed = made.find((x, i) => shots[i].shot && !x.video), told = made.map(({ desc: d, ...x }) => x), problems = made.flatMap(x => (x.problems ?? []).map(p => `${x.name}: ${p}`));
    if (failed) return { state: 'partial', way, reason: `${failed.name} has no video: ${failed.reason ?? failed.why ?? failed.state}`, path: null, shots: told, problems, dir, tookS: r2((Date.now() - t0) / 1000) };
    const now = { shots: shots.map((x, i) => ({ name: x.name, cut: x.shot ? { ...x.cut, clip: made[i].video } : x.cut })), whole };
    const last = had?.path ? had : had?.before ? json(beside(had.before)) : null, change = last?.edit && changesOf(last.edit, now);
    const quiet = pick({ sheet, attach }, ['sheet', 'attach']);
    const r = change && json(planBeside(last.path))?.format === FORMAT ? await globals.film.cut(last.path, { ...change, out: file, ...quiet }) : await globals.film.cut(now.shots.map(x => x.cut), { ...whole, out: file, ...quiet });
    note({ path: r.path, edit: now });
    const bad = made.find(x => x.state && x.state !== 'verified'), all = [...problems, ...r.problems];
    return { ...r, state: r.state === 'verified' && !bad ? 'verified' : 'partial', ...(r.reason ?? bad ? { reason: r.reason ?? `${bad.name}: ${bad.reason ?? bad.problems?.[0] ?? `the take is ${bad.state}`}` } : {}), way, video: r.path, shots: told, problems: all, ...(notes.length ? { warnings: notes } : {}), dir, tookS: r2((Date.now() - t0) / 1000),
      next: `const d = await film.shotOf(${JSON.stringify(r.path)}); change d.shots[0]; await film.take(d, { from: ${JSON.stringify(r.path)} }) films only the shots that changed and puts them in their old place; again: ["${shots.find(x => x.shot)?.name ?? ''}"] films one once more as it is` };
  }
  async function rehearse(desc) {
    const { shots } = read(desc), t0 = Date.now(), out = [];
    for (const x of shots) if (x.shot) await at(x, () => one.plan(x.shot));
    for (const x of shots) if (x.shot) { const r = await at(x, () => one.rehearse(x.shot)); out.push({ name: x.name, ...pick(r, ['state', 'reason', 'fits', 'video', 'sheet', 'problems', 'events', 'inPicture', 'arrivals', 'warnings', 'confirmed', 'frames', 'seconds']) }); }
    const problems = out.flatMap(x => (x.problems ?? []).map(p => `${x.name}: ${p}`)), bad = out.find(x => x.state !== 'verified');
    return { state: bad ? 'partial' : 'verified', ...(bad ? { reason: `${bad.name}: ${bad.reason ?? bad.state}` } : {}), way: 'rehearse', shots: out, problems, tookS: r2((Date.now() - t0) / 1000), next: problems.length ? 'change those shots and film.rehearse again' : 'film.take(film) films them and cuts them into one' };
  }
  async function plan(desc) {
    const { shots } = read(desc), out = [];
    for (const x of shots) if (x.shot) out.push({ name: x.name, ...(await at(x, () => one.plan(x.shot))) });
    return { state: 'valid', way: [...new Set(out.map(x => x.way))].join(' and '), shots: out, warnings: out.flatMap(x => x.warnings.map(w => `${x.name}: ${w}`)) };
  }
  async function changed(what, desc) {
    const had = find(what, 'film.changed'), { shots } = read(desc), again = shots.filter(x => x.shot && !isSame(had, x, false, namesIn(packed(desc)))).map(x => x.name);
    return { again, same: shots.filter(x => x.shot && !again.includes(x.name)).map(x => x.name) };
  }
  const many = desc => isThing(desc) && desc.shots !== undefined;
  return { many, take, rehearse, plan, changed, shotOf: (what, who) => { const had = find(what, 'film.shotOf', false); return had && unpacked(had.desc, who); } };
}
