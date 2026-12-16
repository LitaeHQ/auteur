// Relative stage directions -> world-space marks -> readback -> scoped, disposable cast.
// The planner deals in user-declared floor footprints. It never certifies a site as walkable.
import { randomUUID } from 'node:crypto';
import { hex, modelKey } from '../../natives.mjs';

const example = 'const spec = {origin:[10,20,2],headingDeg:90,marks:{host:{offset:[-1,0,0],face:"guest"},guest:{offset:[2,0,0],from:"host",face:"host"}}}; ';
export const api = [
  { name: 'blocking.plan', sig: 'blocking.plan({origin, headingDeg=0, marks, clearanceM=0, keepOut=[]})',
    returns: '{ok, state:"planned"|"blocked", marks:{role:{pos,headingDeg,radiusM}}, minGapM, conflicts, visualConfirmed:null}',
    tags: ['blocking','stage','marks','formation','layout','group','relative offsets','face each other','rehearse'],
    summary: 'Plan 1–16 named marks offline. origin is a world [x,y,z]. Each mark: {offset:[right,forward,up] in metres, from?:role, face?:role, turnDeg?:number, radiusM?:number}. Offsets always use the stage axes (0 north, +90 west), including chains. Either face another role or turn relative to the stage. Floor circles (default radius 0.35 m) need clearanceM between edges and from keepOut circles {pos:[x,y,z],radiusM} in WORLD space. Ignores height for clearances, does not scan the game.',
    example: example + 'return blocking.plan(spec)' },
  { name: 'blocking.fit', sig: 'blocking.fit(spec, {shifts, turnsDeg=[0]})',
    returns: '{ok,state, tested, feasible, spec, plan, shift, turnDeg, travelM}',
    tags: ['blocking','fit','restage','rotate','avoid obstacles','spacing','clearance','search'],
    summary: 'Search up to 256 combinations of local [right,forward,up] shifts and yaw changes offline, keeping the cast together and keepOut fixed. The feasible candidate with least total role displacement wins. Include zero to try the original. If none fit, spec is null and plan reports the least conflicting attempt, not permission to spawn.',
    example: example + 'spec.keepOut=[{pos:[10,19,2],radiusM:1}]; return blocking.fit(spec,{shifts:[[0,0,0],[0,2,0]],turnsDeg:[0,90]})' },
  { name: 'blocking.copy', sig: 'await blocking.copy(cast, {anchor, radiiM={}, clearanceM=0})',
    returns: '{ok,state:"measured"|"partial",spec,plan,problems,visualConfirmed:null}',
    tags: ['blocking','measure','recreate','copy formation','learn layout','relative','ensemble','pose'],
    summary: 'Learn reusable marks from one frame of a named entity map. Choose an anchor role for the stage origin and yaw. Returns no handles or models in spec: change origin and headingDeg to transport it or pass it to blocking.fit. Missing observations yield no spec. A measured arrangement can still fail plan.ok: footprint radii are yours, not detected. Captures yaw, not gaze, scale, tasks or movement.',
    example: 'const r = await blocking.copy({lead,partner},{anchor:"lead"}); if (!r.ok) return r.problems; return blocking.plan({...r.spec,origin:[15,20,2],headingDeg:60})' },
  { name: 'blocking.check', sig: 'await blocking.check(spec, cast, {tolM=0.25,tolDeg=5}={})',
    returns: '{ok,state:"verified"|"partial", roles, conflicts, problems, visualConfirmed:null}',
    tags: ['blocking','verify','readback','cast','on mark','heading','position','formation','spacing'],
    summary: 'Read one frame of a named entity map against blocking.plan. Check 3D position, heading, actual bearing to a face target, and measured floor gaps. Missing or mismatched identities fail closed. No movement, picture, or claim about the next frame.',
    example: example + 'return await blocking.check(spec,{host:firstPed,guest:secondPed})' },
  { name: 'blocking.take', sig: 'await blocking.take(spec, models, run, {tolM=0.25,tolDeg=5}={})',
    returns: '{ok,state:"completed"|"failed",plan,check?,result?,reason?,cleanup,undo,visualConfirmed:null}',
    changes: 'temporarily spawns a held cast, runs your callback and removes only confirmed new actors',
    tags: ['blocking','stage','take','ensemble','cast','spawn','choreography','temporary','cleanup','undo'],
    summary: 'Offline Story Mode only, clear loaded exterior. Up to 16 new peds; models maps each role to an exact ped model name or key. Marks specify ped origins (about 1 m above ground). Uses ground snap. Calls await run(cast) only after fresh identities, ground and poses check out. Return the evidence directly, or {ok, ...} for combined checks. A top-level contradiction, missed or inconclusive check fails the take. Always attempts cleanup of confirmed receipts. Check cleanup.ok; retry undo with intent.undo(token). Lost/untrusted receipts remain uncertain, never bulk-cleared. A completed callback is not visual proof. See docs/blocking.md.',
    example: 'return await blocking.take(spec,{host:hostModel,guest:guestModel},async cast => { await sleep(250); return await blocking.check(spec,cast) })' },
];

export const checks = [
  { name: 'blocking: restage a pair without disturbing their spacing or eye line',
    code: example + 'spec.keepOut=[{pos:[10,19,2],radiusM:1}]; const fit=blocking.fit(spec,{shifts:[[0,0,0],[0,2,0]]}); return fit.ok && fit.feasible===1 && fit.plan.marks.host.headingDeg===0 && fit.plan.marks.guest.headingDeg===180 && fit.plan.marks.host.pos[0]===8' },
];

const rad = Math.PI / 180;
const wrap = d => (d % 360 + 360) % 360;
const diff = (a,b) => Math.abs(wrap(a - b + 180) - 180);
const distance = (a,b) => Math.hypot(...a.map((v,i) => v - b[i]));
const bearing = (a,b) => Math.hypot(a[0]-b[0], a[1]-b[1]) < 1e-6 ? null : wrap(Math.atan2(a[0]-b[0], b[1]-a[1]) / rad);
const add = ([x,y,z], [r,f,u], deg) => {
  const c = Math.cos(deg * rad), s = Math.sin(deg * rad);
  return [x+r*c-f*s, y+r*s+f*c, z+u];
};
const dict = x => x && typeof x === 'object' && !Array.isArray(x);
const vector = x => Array.isArray(x) && x.length === 3 && [x[0],x[1],x[2]].every(n => Number.isFinite(n) && Math.abs(n) <= 1e6);
const err = e => String(e?.message ?? e);
const unique = xs => new Set(xs).size === xs.length;

// A callback may just log or return telemetry. Only interpret its direct
// verdict: nested rows can include earlier, deliberately rejected attempts.
const negativeStates = new Set([
  'failed','partial','refused','unsupported','unavailable','timed_out','blocked',
  'contradicted','not_observed','inconclusive','gap','outside','unconfirmed','mismatch','missed',
]);
function callbackProblem(result) {
  if (result === false) return 'returned false';
  const state = result?.state;
  if (negativeStates.has(state)) return state;
  if (result?.ok === false) return 'ok:false';
  if (result?.semanticVerdict === false || result?.visualConfirmed === false) return 'negative visual verdict';
  if (state === 'compared' && result.pick === null) return 'no matching take';
  if (state === 'measured' && (result.isolatedGain === false || result.backToBaseline === false))
    return 'colour change or restoration not confirmed';
  return null;
}

// The same circle test is applied to intended marks and to the fresh measurements.
function gaps(marks, keepOut, clearanceM) {
  const roles = Object.keys(marks), conflicts = [];
  let minGapM = null;
  function compare(role, b, against) {
    const a = marks[role];
    const gapM = Math.hypot(a.pos[0]-b.pos[0], a.pos[1]-b.pos[1]) - a.radiusM - b.radiusM;
    minGapM = minGapM === null ? gapM : Math.min(minGapM, gapM);
    if (gapM < clearanceM - 1e-9) conflicts.push({role, ...against, gapM, shortM: clearanceM - gapM});
  }
  roles.forEach((role,i) => {
    for (const other of roles.slice(i+1)) compare(role, marks[other], {other});
    keepOut.forEach((b,index) => compare(role, b, {keepOut:index}));
  });
  return {minGapM, conflicts};
}

export function install({ GtaError, Entity, Ped, handleOf, req, globals, s, E, log }) {
  function need(ok, message) { if (!ok) throw new GtaError('blocking: ' + message); }
  function fields(x, keys, label) {
    need(dict(x), label + ' must be an object');
    for (const k of Object.keys(x)) need(keys.includes(k), 'unknown ' + label + ' field ' + k);
  }
  function num(v, name, min=0, max=1e6) {
    need(Number.isFinite(v) && v >= min && v <= max, name + ' must be a number in ' + min + '..' + max);
    return v;
  }
  function list(xs, name, min, max) {
    need(Array.isArray(xs) && xs.length >= min && xs.length <= max, name + ' needs ' + min + '–' + max + ' entries');
    return [...xs]; // don't let holes bypass validation
  }
  function roleNames(map) {
    need(dict(map), 'expected a map of role names');
    const names = list(Object.keys(map), 'roles', 1, 16);
    for (const role of names)
      need(/^[A-Za-z][\w-]{0,47}$/.test(role) && !(role in Object.prototype) && role !== 'then', 'invalid role ' + role);
    return names;
  }
  function compile(spec) {
    fields(spec, ['origin','headingDeg','marks','clearanceM','keepOut'], 'spec');
    const {origin, headingDeg=0, marks, clearanceM=0, keepOut=[]} = spec;
    need(vector(origin), 'origin must be a finite world [x,y,z]');
    num(headingDeg, 'headingDeg', -1e6);
    num(clearanceM, 'clearanceM');
    need(dict(marks), 'marks must map role names to offsets');
    const names = roleNames(marks);
    const obstacles = list(keepOut, 'keepOut', 0, 64).map(q => {
      fields(q, ['pos','radiusM'], 'keepOut');
      need(vector(q.pos), 'keepOut needs world pos [x,y,z]');
      return {pos:[...q.pos], radiusM:num(q.radiusM,'keepOut radiusM',0.001)};
    });
    const positions = new Map(), pending = new Set();
    function locate(role) {
      if (positions.has(role)) return positions.get(role);
      need(names.includes(role), 'unknown role ' + role);
      need(!pending.has(role), 'cyclic from reference at ' + role);
      pending.add(role);
      const m = marks[role];
      fields(m, ['from','offset','face','turnDeg','radiusM'], role);
      need(vector(m.offset), role + ' needs a finite offset [right,forward,up]');
      const pos = add(m.from === undefined ? origin : locate(m.from), m.offset, headingDeg);
      need(vector(pos), role + ' is out of bounds');
      pending.delete(role);
      positions.set(role,pos);
      return pos;
    }
    const resolved = {};
    for (const role of names) {
      const pos = locate(role), {face,turnDeg,radiusM=.35} = marks[role];
      need(face === undefined || turnDeg === undefined, role + ' cannot use both face and turnDeg');
      const heading = face === undefined ? wrap(headingDeg + num(turnDeg === undefined ? 0 : turnDeg, role + ' turnDeg', -1e6)) : bearing(pos,locate(face));
      need(heading !== null, role + ' cannot face a coincident mark');
      resolved[role] = {pos,headingDeg:heading,radiusM:num(radiusM, role + ' radiusM',.001), ...(face === undefined ? {} : {face})};
    }
    const measured = gaps(resolved, obstacles, clearanceM);
    const ok = !measured.conflicts.length;
    return {names, obstacles, clearanceM, plan:{ok,state:ok?'planned':'blocked',marks:resolved,...measured,visualConfirmed:null}};
  }
  const plan = spec => compile(spec).plan;

  function fit(spec, opts) {
    const original = plan(spec);
    fields(opts, ['shifts','turnsDeg'], 'fit');
    const shifts = list(opts.shifts, 'shifts', 1, 256);
    const turns = list(opts.turnsDeg === undefined ? [0] : opts.turnsDeg, 'turnsDeg', 1, 256);
    const tested = shifts.length * turns.length;
    need(tested <= 256, 'at most 256 shift and turn combinations');
    let best, feasible = 0;
    for (const shift of shifts) for (const turnDeg of turns) {
      need(vector(shift), 'shifts must be [right,forward,up] triples');
      num(turnDeg, 'turnsDeg', -1e6);
      const heading = spec.headingDeg ?? 0;
      const option = {...spec, origin:add(spec.origin,shift,heading), headingDeg:wrap(heading+turnDeg)};
      const p = plan(option);
      const travelM = Object.entries(p.marks).reduce((d,[role,m]) => d + distance(m.pos,original.marks[role].pos),0);
      if (p.ok) feasible++;
      if (!best || p.conflicts.length < best.plan.conflicts.length ||
        (p.conflicts.length === best.plan.conflicts.length && travelM < best.travelM))
        best = {ok:p.ok,state:p.state,shift,turnDeg,travelM,plan:p,spec:p.ok?option:null};
    }
    return {...best, tested, feasible};
  }

  function tolerance(o) {
    fields(o,['tolM','tolDeg'],'tolerance');
    const {tolM=.25,tolDeg=5} = o;
    return {tolM:num(tolM,'tolM',0,2),tolDeg:num(tolDeg,'tolDeg',0,45)};
  }
  function exact(map, names, label) {
    fields(map,names,label);
    for (const role of names) need(Object.hasOwn(map,role), 'missing ' + label + ' role ' + role);
  }
  const key = h => typeof h === 'string' && /^0x[\da-f]{1,16}:0x[\da-f]{1,16}$/i.test(h)
    ? h.split(':').map(n => hex(n)).join(':') : null;
  async function inspect(handles) {
    const r = await req('entity.inspectMany', {entities:handles});
    const rows = r?.value?.entities;
    need(r?.state === 'verified' && r.ok !== false && Array.isArray(rows) && rows.length === handles.length,
      'incomplete entity.inspectMany readback');
    return rows;
  }
  function readable(row, {handle,id}) {
    return key(handle) && key(row?.handle) === key(handle) && (!id || row.id === id) &&
      row.exists === true && !row.error && vector(row.pos) && Number.isFinite(row.headingDeg);
  }
  function compare(sheet, ids, rows, {tolM,tolDeg}) {
    const {plan:p, names} = sheet, roles = {}, measured = {}, problems = [];
    if (!p.ok) problems.push('planned marks conflict');
    names.forEach((role,i) => {
      const row = rows[i], target = p.marks[role], {handle} = ids[i];
      if (!readable(row,ids[i])) {
        roles[role] = {ok:false,handle,reason:'missing, wrong identity or unreadable pose'};
        problems.push(role + ': ' + roles[role].reason);
        return;
      }
      const {pos,headingDeg} = row;
      measured[role] = {pos,radiusM:target.radiusM};
      const posErrorM = distance(pos,target.pos), headingErrorDeg = diff(headingDeg,target.headingDeg);
      roles[role] = {ok:posErrorM <= tolM && headingErrorDeg <= tolDeg,handle,pos,headingDeg,posErrorM,headingErrorDeg};
    });
    for (const role of names) {
      const {face} = p.marks[role], row = roles[role];
      if (!row.pos) continue;
      if (face) {
        const to = roles[face].pos, d = to ? bearing(row.pos,to) : null;
        row.faceErrorDeg = d === null ? null : diff(row.headingDeg,d);
        row.ok &&= d !== null && row.faceErrorDeg <= tolDeg;
      }
      if (!row.ok) problems.push(role + ': position, heading or actual facing outside tolerance');
    }
    const measuredGaps = gaps(measured,sheet.obstacles,sheet.clearanceM);
    if (measuredGaps.conflicts.length) problems.push('measured clearance violated');
    const ok = !problems.length;
    return {ok,state:ok?'verified':'partial',roles,problems,...measuredGaps,visualConfirmed:null};
  }
  async function sample(names, cast) {
    exact(cast,names,'cast');
    const ids = [];
    for (const role of names) {
      const e = cast[role];
      need(e instanceof Entity, role + ' needs an Entity');
      const handle = await handleOf(e);
      need(key(handle), role + ' needs a concrete handle');
      ids.push({handle,id:e.id});
    }
    need(unique(ids.map(x => key(x.handle))), 'roles need distinct handles');
    return {ids, rows:await inspect(ids.map(x => x.handle))};
  }
  async function check(spec, cast, options={}) {
    const sheet = compile(spec), limits = tolerance(options);
    const {ids,rows} = await sample(sheet.names,cast);
    return compare(sheet,ids,rows,limits);
  }

  async function copy(cast, options) {
    const names = roleNames(cast);
    fields(options,['anchor','radiiM','clearanceM'],'copy');
    const {anchor,radiiM={},clearanceM=0} = options;
    need(names.includes(anchor),'choose an anchor role');
    fields(radiiM,names,'radiiM');
    num(clearanceM,'clearanceM');
    const radii = names.map(name => num(Object.hasOwn(radiiM,name) ? radiiM[name] : .35, name + ' radiusM', .001));
    const {ids,rows} = await sample(names,cast);
    const problems = names.filter((_,i) => !readable(rows[i],ids[i])).map(name => name + ': pose not confirmed');
    if (problems.length) return {ok:false,state:'partial',spec:null,plan:null,problems,visualConfirmed:null};
    const base = rows[names.indexOf(anchor)];
    const origin = [...base.pos], headingDeg = wrap(base.headingDeg);
    const marks = Object.fromEntries(names.map((name,i) => {
      const row = rows[i], delta = row.pos.map((v,j) => v - origin[j]);
      return [name,{offset:add([0,0,0],delta,-headingDeg),turnDeg:wrap(row.headingDeg - headingDeg),radiusM:radii[i]}];
    }));
    const spec = {origin,headingDeg,marks,clearanceM};
    return {ok:true,state:'measured',spec,plan:plan(spec),problems,visualConfirmed:null};
  }

  // Neither a tag nor a before/after diff authorizes a deletion. Every candidate has to
  // match its own fresh spawn receipt, including the per-slot nonce, on EACH attempt.
  function sameSession() {
    const h = E.bridge.hello;
    need(h && h.pid === s.h.pid && h.instance === s.h.instance && h.game_build === s.h.game_build,
      'game or addon changed; no further staging');
  }
  function matches(row, id) {
    return row?.exists === true && !row.error && row.kind === 'ped' && row.owner === 'auteur' &&
      key(row.handle) !== key(s.player) && row.source === 'direct_spawn' && row.isPlayer === false && row.id === id.id &&
      key(row.handle) === key(id.handle) && typeof row.model === 'string' &&
      /^0x[\da-f]{1,16}$/i.test(row.model) && hex(row.model) === id.model &&
      Array.isArray(row.tags) && row.tags.includes(id.tag);
  }
  function gone(row,id) {
    return row?.exists === false && !row.error && key(row.handle) === key(id.handle) && (!row.id || row.id === id.id);
  }
  async function remove(id) {
    const [before] = await inspect([id.handle]);
    sameSession();
    if (gone(before,id)) return true;
    need(matches(before,id), 'identity changed or uncertain; not deleting ' + id.id);
    const r = await req('entity.delete',{entity:id.handle,force:false,ownedOnly:true});
    need(r?.state === 'verified' && r.ok !== false && r.value?.deleted === true, r?.reason || 'delete not confirmed');
    const [after] = await inspect([id.handle]);
    sameSession();
    need(gone(after,id), 'absence not confirmed for ' + id.id);
    return true;
  }
  function clearOfPlayer(player, marks) {
    need(player?.exists === true && !player.error && key(player.handle) === key(s.player) && player.isPlayer === true &&
      player.dead === false && vector(player.pos), 'cannot confirm current player');
    for (const mark of marks) {
      const d = Math.hypot(mark.pos[0]-player.pos[0],mark.pos[1]-player.pos[1]);
      need(d >= mark.radiusM + 1 && distance(mark.pos,player.pos) <= 100, 'stage clear of the player and within 100 m');
    }
  }

  let busy = false;
  async function take(spec, models, run, options={}) {
    const sheet = compile(spec), {names,plan:p} = sheet, limits = tolerance(options);
    need(p.ok, 'marks conflict; inspect blocking.plan(spec) first');
    exact(models,names,'models');
    need(typeof run === 'function', 'take requires a callback');
    const tag = 'blocking-' + randomUUID();
    const slots = names.map((role,i) => {
      const {pos,headingDeg} = p.marks[role], model = models[role];
      need(typeof model === 'string' && (/^0x[\da-f]{1,16}$/i.test(model) ? BigInt(model) !== 0n :
        !/^0x/i.test(model) && /^[a-z\d_-]{1,128}$/i.test(model)), role + ' needs an exact ped model name or key');
      return {model,pos,heading:headingDeg,tags:[tag,tag + '-' + i]};
    });
    need(!busy,'another take is active');
    need(s.h.protocol >= 4 && s.h.pid && s.h.instance, 'take needs a current addon with session identity');
    busy = true;
    try {
      // A stale ledger ID can be resurrected on a reused handle. Reject either even
      // when the slot otherwise looks correct. Never use ledger differences to clean up.
      const ledger = await req('ledger.list',{includeGone:true});
      need(Array.isArray(ledger?.entities) && !ledger.truncated && ledger.entities.every(x => x?.id && key(x.handle)),
        'cannot establish pre-existing identities');
      const prior = new Set(ledger.entities.flatMap(x => [x.id,key(x.handle)]));
      need(key(s.player), 'no current player');
      const [player] = await inspect([s.player]);
      sameSession();
      clearOfPlayer(player,Object.values(p.marks));
      const journal = globals.intent.journal(tag);
      const out = {ok:false,state:'failed',plan:p,tag,visualConfirmed:null,undo:journal.token};
      log('blocking.take: ' + tag + ' cleanup ' + journal.token);
      let uncertain = true, canRemove = false;
      try {
        const reply = await req('spawn.many',{kind:'ped', slots, groundSnap:true,hold:true,persistent:true}, {timeout:60000});
        sameSession();
        const rows = reply?.value?.entities;
        out.warnings = reply?.warnings ?? [];
        need(Array.isArray(rows), 'missing spawn receipts');
        const ids = [];
        out.slots = rows.map(r => ({role:names[r?.slot],groundZ:r?.groundZ,aboveGroundM:r?.aboveGroundM,error:r?.error}));
        uncertain = !['partial','verified','failed'].includes(reply.state) || rows.length !== slots.length || !unique(rows.map(r => r?.slot));
        for (const row of rows) {
          const i = row?.slot;
          if (!Number.isInteger(i) || !slots[i] || rows.filter(x => x?.slot === i).length !== 1) { uncertain = true; continue; }
          if (row.exists === false && row.error && !row.handle) continue;
          const {model,tags} = slots[i];
          const id = {handle:row.handle,id:row.id,model:hex(/^0x/i.test(model)?model:modelKey(model)),tag:tags[1]};
          if (!key(id.handle) || typeof id.id !== 'string' || !/^ped:\d+$/.test(id.id) ||
            prior.has(key(id.handle)) || prior.has(id.id) || !matches(row,id) ||
            rows.some(x => x !== row && (x?.id === id.id || key(x?.handle) === key(id.handle)))) {
            uncertain = true;
            continue;
          }
          ids[i] = id;
          journal.add('remove ' + names[i] + ' ' + id.id, async () => {
            need(canRemove, 'still inside blocking.take');
            return remove(id);
          });
        }
        out.receipts = Object.fromEntries(names.flatMap((name,i) => ids[i] ? [[name,ids[i].id]] : []));
        uncertain ||= reply.value.spawned !== Object.keys(out.receipts).length;
        need(!uncertain && reply.state === 'verified' && reply.ok !== false && reply.value.spawned === slots.length &&
          names.every((_,i) => ids[i]) && rows.every(r => r.groundSnapped === true && Number.isFinite(r.groundZ) && Number.isFinite(r.aboveGroundM) &&
            Math.abs(r.aboveGroundM - 1) <= .3 + 1e-9 && r.floating === false && r.held === true),
          reply.reason || 'incomplete or untrusted cast, hold or ground receipts');
        const current = await inspect([...ids.map(x => x.handle),s.player]);
        const playerNow = current.pop();
        sameSession();
        need(current.every((r,i) => matches(r,ids[i]) && r.dead === false && !r.vehicle && r.attached === false),
          'identity changed or actor unavailable before cue');
        out.check = compare(sheet,ids,current,limits);
        need(out.check.ok, 'cast is off mark');
        clearOfPlayer(playerNow,current.map((r,i) => ({pos:r.pos,radiusM:p.marks[names[i]].radiusM})));
        const cast = Object.fromEntries(names.map((name,i) => [name,Object.assign(new Ped(ids[i].handle),{id:ids[i].id})]));
        out.result = await run(cast);
        const problem = callbackProblem(out.result);
        if (problem) throw new GtaError('blocking: callback reported failure: ' + problem);
      } catch (e) { out.reason = err(e); }
      finally {
        canRemove = true;
        try {
          const cleanup = await globals.intent.undo(journal.token);
          out.cleanup = {...cleanup,ok:cleanup.ok && !uncertain,uncertain};
          if (cleanup.ok) out.undo = null;
        } catch (e) { out.cleanup = {ok:false,failed:[err(e)],uncertain}; }
      }
      if (!out.cleanup.ok) out.reason ??= 'cleanup incomplete or unconfirmed';
      if (out.reason === undefined) { out.ok = true; out.state = 'completed'; }
      return out;
    } finally { busy = false; }
  }

  return {globals:{blocking:{plan,fit,copy,check,take}}};
}
