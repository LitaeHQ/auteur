// One world.discover request per snapshot, without moving or spawning anything.
// Keep joins and geometry local to each returned sample. Never infer absence from a shortlist.
import { createHash } from 'node:crypto';
import { axesFromRotation, toLocal } from './spatial.mjs';

export const api = [
  { name: 'world.survey', sig: 'world.survey({ radius = 40, limit = 8, center, kinds = "all" } = {})',
    returns: '{ schema, source, query, coverage, me, nearby, links, note }',
    tags: ['situational awareness', 'scene graph', 'surroundings', 'survey', 'driver', 'relationships', 'nearby'],
    summary: 'What is around me or [x,y,z]? One read-only world.discover request. Shows reported identities, poses, vehicle links, and nearest neighbours. Radius 1–200 m, limit 1–12 besides me, kinds all/peds/vehicles/objects. Keeps one nearest representative per kind where space permits then fills by distance. coverage distinguishes engine cuts from this shortlist. localM = [right,forward,up] from the player, not the camera. A missing driver does NOT mean empty. No visibility, clearance or permission guarantees. Use world.select on this answer, then recheck with await entity(handle).inspect() before acting.',
    example: 'const s = await world.survey(); return { coverage:s.coverage, actors:world.select(s,{kind:"ped"}), links:s.links }' },
  { name: 'world.select', sig: 'world.select(survey, { from, kind, withinM, side: name, role: name, owner, model } = {})',
    returns: '{ from, matches, sampleOnly, note }',
    tags: ['neighbours', 'relative', 'ahead', 'left', 'driver', 'candidate', 'survey'],
    summary: 'Search a survey without another game call. from is any surveyed handle (default me); matches exclude that anchor. Optional kind ped/vehicle/object, exact model hash, ledger owner auteur/user/ambient, withinM (3D), side left/right/ahead/behind (half planes in the anchor heading), role driver/driven (both reports agree) or usingVehicle (ped report). Sorted by centre distance, not surface gap. Empty results apply only to the supplied sample. Handles and transforms can go stale.',
    example: 'const s = await world.survey(); const v = world.select(s,{kind:"vehicle"}).matches[0]; return v && world.select(s,{from:v.handle,kind:"object",side:"ahead",withinM:12})' },
  { name: 'world.changes', sig: 'world.changes(before, after, { minMoveM = 0.25, minTurnDeg = 3 } = {})',
    returns: '{ compared, changed, newlySeen, notResampled, ambiguous, playerChanged, sampleOnly, note }',
    tags: ['survey', 'compare', 'changed', 'delta', 'activity', 'turn'],
    summary: 'Compare two supplied surveys of one addon instance, including me, by matching handle, kind, model and ledger ID. Reports endpoint shifts in world metres, shortest heading turns in degrees and changes to driver/vehicle reports, not the path, cause, or current state. Ambiguous identities are not compared. Newly seen and not resampled do NOT imply spawn or removal. Offline; no game call.',
    example: 'const a = await world.survey(); await sleep(600); return world.changes(a, await world.survey())' },
];

const SCHEMA = 'auteur.survey/1', MAX = 12;
const kinds = ['ped', 'vehicle', 'object'];
const owners = ['auteur', 'user', 'ambient'];
const sources = ['ledger', 'seats', 'nearby', 'pedPool', 'vehiclePool', 'objectPool'];
const bounded = (x, lo, hi) => Number.isFinite(x) && x >= lo && x <= hi;
const point = p => Array.isArray(p) && p.length === 3 && [0,1,2].every(i => bounded(p[i], -1e7, 1e7));
const handle = x => typeof x === 'string' && /^0x[\dA-F]{1,16}:0x[\dA-F]{1,16}$/.test(x) && x !== '0x0:0x0';
const hash = x => typeof x === 'string' && /^0x[\dA-F]{1,16}$/.test(x) && x !== '0x0';
const ledger = x => typeof x === 'string' && /^[a-z]{1,12}:\d{1,20}$/.test(x);
const dist = (a,b) => Math.hypot(a[0]-b[0], a[1]-b[1], a[2]-b[2]);
const round = x => Math.round(x * 1000) / 1000 || 0;
const nearest = (a,b) => a.distanceM - b.distanceM || a.handle.localeCompare(b.handle);
const profile = h => {
  if (!Number.isSafeInteger(h?.pid) || h.pid <= 0 || !h.instance || typeof h.instance !== 'string' ||
      !Number.isSafeInteger(h.game_build) || typeof h.simulator !== 'boolean') return null;
  // Do not export arbitrary hello fields (e.g. installation paths).
  return createHash('sha256').update(JSON.stringify([h.pid,h.instance,h.game_build,h.simulator])).digest('hex').slice(0,32);
};
function relative(a,b) {
  const localM = a.headingDeg == null ? null : toLocal({pos:a.pos, ...axesFromRotation([0,0,a.headingDeg])}, b.pos).map(round);
  return { distanceM: dist(a.pos, b.pos), localM };
}

// The addon calls GET_PED_IN_VEHICLE_SEAT(-1), not every seat, for vehicle.occupied.
// Never describe unobserved passengers, or silently join reports to an off-page entity.
function links(nodes) {
  const by = new Map(nodes.map(n => [n.handle,n]));
  const pairs = new Map();
  function note(ped, vehicle, field) {
    const key = ped + '/' + vehicle;
    if (!pairs.has(key)) pairs.set(key, {ped,vehicle});
    pairs.get(key)[field] = true;
  }
  for (const n of nodes) {
    if (n.vehicle) note(n.handle,n.vehicle,'pedReport');
    if (n.driver) note(n.driver,n.handle,'driverReport');
  }
  return [...pairs.values()].map(pair => {
    const p = by.get(pair.ped), v = by.get(pair.vehicle);
    const conflict = (p && p.kind !== 'ped') || (v && v.kind !== 'vehicle') ||
      (p?.vehicle && p.vehicle !== pair.vehicle) || (pair.driverReport && [...pairs.values()].some(t =>
        t.driverReport && t.ped === pair.ped && t.vehicle !== pair.vehicle));
    const status = conflict ? 'conflict' : !p || !v ? 'offPage'
      : pair.pedReport && pair.driverReport ? 'driver' : pair.driverReport ? 'driverReported' : 'usingVehicle';
    return { ...pair, status };
  });
}

export function install({E,s,req,files,GtaError}) {
  const fail = why => { throw new GtaError(why); };
  function options(name,o,keys) {
    if (!o || typeof o !== 'object' || Array.isArray(o) || Object.keys(o).some(k => !keys.includes(k)))
      fail('world.' + name + ': expected options with ' + keys.join(', ') + '.');
  }
  function read(it,kind) {
    if (it?.exists !== true || it.kind !== kind || !handle(it.handle) || !point(it.pos)) return null;
    const n = {handle:it.handle,kind,model:hash(it.model) ? it.model : null,pos:[...it.pos]};
    if (ledger(it.id)) n.id = it.id;
    if (owners.includes(it.owner)) n.owner = it.owner;
    if (bounded(it.headingDeg,0,360)) n.headingDeg = it.headingDeg % 360;
    if (bounded(it.speedKmh,0,1e5)) n.speedKmh = it.speedKmh;
    for (const key of ['attached','inAir','dead','isPlayer']) if (typeof it[key] === 'boolean') n[key] = it[key];
    if (kind === 'ped' && handle(it.vehicle)) n.vehicle = it.vehicle;
    if (kind === 'vehicle' && handle(it.driver) && it.occupied !== false) n.driver = it.driver;
    return n;
  }

  async function survey(opts = {}) {
    options('survey',opts,['radius','limit','center','kinds']);
    const {radius=40, limit=8, center, kinds:which='all'} = opts;
    if (!bounded(radius,1,200) || !Number.isInteger(limit) || !bounded(limit,1,MAX) ||
        (center !== undefined && !point(center)) || !['all','peds','vehicles','objects'].includes(which))
      fail('world.survey: radius 1–200 m, limit 1–12 (integer), center [x,y,z], kinds all/peds/vehicles/objects.');
    if (s.offline) fail('world.survey: no connected game. Use a saved survey with world.select or reconnect the addon.');
    if (!(s.h?.protocol >= 4)) fail('world.survey requires protocol 4 discovery. Update the addon or try world.scan.');
    const start = s.h, key = profile(start);
    const body = {radius, max:limit, hops:0, kinds:which, pools:true};
    if (center) body.center = [...center];
    const r = await req('world.discover',body,{timeout:30000});
    if (!E.bridge.hello || profile(E.bridge.hello) !== key || (!key && E.bridge.hello !== start))
      fail('world.survey: game session changed during discovery; retry in a new run.');
    const v = r?.value;
    if (!r?.ok || !['verified','partial'].includes(r.state) || !v)
      fail('world.survey: no usable discovery response. Check status and world.scan before trying again.');
    const me = read(v.me,'ped');
    if (!me) fail('world.survey: no valid player pose. Wait for the world to load and retry.');
    const origin = v.query?.center;
    if (!point(origin) || !bounded(v.query.radius?.applied,1,200))
      fail('world.survey: discovery omitted its search area. Check the addon version.');
    const buckets = [], seen = new Set([me.handle]), duplicate = new Set();
    const counts = {};
    for (const kind of kinds) {
      const field = kind + 's';
      if (which !== 'all' && which !== field) continue;
      const list = v[field];
      if (!Array.isArray(list) || list.length > limit)
        fail('world.survey: missing or oversized ' + field + ' list; check the addon version.');
      const bucket = [];
      for (const row of list) {
        if (!handle(row?.handle)) continue;
        if (seen.has(row.handle)) { duplicate.add(row.handle); continue; }
        seen.add(row.handle);
        const n = read(row,kind);
        if (!n) continue;
        bucket.push({...n,distanceM:dist(n.pos,origin)});
      }
      const found = v.counts?.found?.[field];
      counts[field] = {found:Number.isSafeInteger(found) && found >= list.length ? found : null, received:list.length, shown:0};
      buckets.push(bucket);
    }
    if (duplicate.has(me.handle)) fail('world.survey: ambiguous player handle, retry discovery.');
    const groups = buckets.map(g => g.filter(n => !duplicate.has(n.handle)).sort(nearest));
    const eligible = groups.reduce((a,g) => a + g.length,0);
    const discarded = Object.values(counts).reduce((a,c) => a + c.received,0) - eligible;
    // Keep a crowd from hiding a vehicle or prop. Ranking is by distance from the query origin, not me.
    const reps = groups.flatMap(g => g.slice(0,1)).sort(nearest);
    const nearby = [...reps,...groups.flatMap(g => g.slice(1)).sort(nearest)].slice(0,limit).sort(nearest);
    const nodes = [me,...nearby];
    for (const n of nodes) {
      if (n !== me) {
        counts[n.kind + 's'].shown++;
        n.distanceM = round(n.distanceM);
        n.localM = relative(me,n).localM;
      }
      if (n.model) {
        try {
          const label = files.modelName(n.model);
          if (typeof label === 'string' && /^[\p{L}\p{N} ()_.-]{1,90}$/u.test(label)) n.catalogueLabel = label;
        } catch { /* Optional, cached label data is not needed to use an observed hash. */ }
      }
      const nn = nodes.filter(x => x !== n).map(x => ({handle:x.handle,distanceM:dist(n.pos,x.pos)})).sort(nearest)[0];
      if (nn) n.nearestShown = {handle:nn.handle,distanceM:round(nn.distanceM)};
    }
    const c = v.coverage ?? {};
    const reported = xs => sources.filter(k => Array.isArray(xs) && xs.includes(k));
    const engineComplete = r.state === 'verified' && c.complete === true && c.truncated === false &&
      c.nearbyListsCapped === false && v.query.clamped?.length === 0 &&
      Object.values(counts).every(q => q.found === q.received);
    const omitted = eligible - nearby.length;
    return {schema:SCHEMA, source:{op:'world.discover',runtime:s.h.simulator === true ? 'simulator' : s.h.simulator === false ? 'game' : 'unknown',
      session:key, build:Number.isSafeInteger(s.h.game_build) ? s.h.game_build : null, receivedAtMs:Date.now()},
      query:{center:[...origin],radius:v.query.radius.applied,requestedRadius:radius,kinds:which,limit},
      coverage:{engineComplete, complete:engineComplete && !discarded && !omitted, counts, discarded, omitted,
        sources:reported(c.sources), unavailable:reported(c.unavailable), clamped:!!v.query.clamped?.length,
        engineTruncated:c.truncated === true, nearbyListsCapped:c.nearbyListsCapped === true},
      me, nearby, links:links(nodes),
      note:'Sample of loaded entities, not visibility or clearance. Driver is not all seats. Labels are cached; distances and localM [right,forward,up] are derived. Recheck entity(handle).inspect() before acting.'};
  }

  // Survey objects can cross scripts as JSON. Validate again and rebuild all joins instead of trusting
  // stale derived fields. A comparison of supplied input is not a new game observation.
  function index(x) {
    const bad = () => fail('Expected a complete world.survey() result with unique valid entities, not a list or truncated display.');
    if (x?.schema !== SCHEMA || !Array.isArray(x.nearby) || x.nearby.length > MAX || x.me?.kind !== 'ped' ||
        !['simulator','game','unknown'].includes(x.source?.runtime)) bad();
    const m = new Map();
    for (const n of [x.me,...x.nearby]) {
      if (!handle(n?.handle) || m.has(n.handle) || !point(n.pos) || !kinds.includes(n.kind) ||
          !(n.model === null || hash(n.model)) || (n.id !== undefined && !ledger(n.id)) ||
          (n.headingDeg !== undefined && !bounded(n.headingDeg,0,360)) ||
          (n.driver !== undefined && !(n.kind === 'vehicle' && handle(n.driver))) ||
          (n.vehicle !== undefined && !(n.kind === 'ped' && handle(n.vehicle)))) bad();
      m.set(n.handle,n);
    }
    return m;
  }
  function select(snapshot,opts = {}) {
    options('select',opts,['from','kind','withinM','side','role','owner','model']);
    const by = index(snapshot);
    const {from=snapshot.me.handle, kind, withinM, side, role, owner, model} = opts;
    const a = by.get(from);
    if (!a) fail('world.select: from must be a handle in the survey.');
    if (![undefined,...kinds].includes(kind) || ![undefined,...owners].includes(owner) ||
        (withinM !== undefined && !bounded(withinM,0,1e7)) || (model !== undefined && !hash(model)) ||
        ![undefined,'ahead','behind','left','right'].includes(side) ||
        ![undefined,'driver','driven','usingVehicle'].includes(role))
      fail('world.select: check kind, ledger owner, numeric withinM, model hash, side (left/right/ahead/behind) or role (driver/driven/usingVehicle).');
    if (side && a.headingDeg == null) fail('world.select: no heading for that anchor. Omit side or survey again.');
    const graph = links([...by.values()]), matches = [];
    for (const n of by.values()) {
      if (n === a || (kind && kind !== n.kind) || (owner && owner !== n.owner) || (model && model !== n.model)) continue;
      if (role === 'usingVehicle' && !n.vehicle) continue;
      if (role === 'driver' && !graph.some(e => e.status === 'driver' && e.ped === n.handle)) continue;
      if (role === 'driven' && !graph.some(e => e.status === 'driver' && e.vehicle === n.handle)) continue;
      const {distanceM,localM} = relative(a,n);
      if (withinM !== undefined && distanceM > withinM) continue;
      if (side && !({right:localM[0]>0,left:localM[0]<0,ahead:localM[1]>0,behind:localM[1]<0})[side]) continue;
      matches.push({handle:n.handle,kind:n.kind,model:n.model,distanceM,localM});
    }
    return {from, matches:matches.sort(nearest).map(n => ({...n,distanceM:round(n.distanceM)})),
      sampleOnly:true, note:'Computed from the supplied survey only. No matches does not prove absence.'};
  }

  function changes(before,after,opts = {}) {
    options('changes',opts,['minMoveM','minTurnDeg']);
    const {minMoveM=0.25,minTurnDeg=3} = opts;
    if (!bounded(minMoveM,0,1e7) || !bounded(minTurnDeg,0,180))
      fail('world.changes: use nonnegative minMoveM and minTurnDeg between 0 and 180.');
    const a = index(before), b = index(after);
    const x = before.source, y = after.source;
    if (!/^[\da-f]{32}$/.test(x.session) || x.session !== y.session || x.build !== y.build ||
        x.runtime === 'unknown' || x.runtime !== y.runtime)
      fail('world.changes: need two surveys from the same known game session, build and addon instance.');
    if (!Number.isSafeInteger(x.receivedAtMs) || !Number.isSafeInteger(y.receivedAtMs) || y.receivedAtMs < x.receivedAtMs)
      fail('world.changes: use surveys in receipt order (before, after).');
    const changed = [], newlySeen = [], notResampled = [], ambiguous = [];
    let compared = 0;
    for (const [h,n] of a) {
      const t = b.get(h);
      if (!t) { notResampled.push(h); continue; }
      if (!n.model || n.model !== t.model || n.kind !== t.kind || n.id !== t.id) { ambiguous.push(h); continue; }
      compared++;
      const delta = {};
      const metres = dist(n.pos,t.pos);
      if (metres > 0 && metres >= minMoveM) {
        delta.movedM = round(metres);
        delta.worldDeltaM = t.pos.map((v,i) => round(v-n.pos[i]));
      }
      if (n.headingDeg != null && t.headingDeg != null) {
        const d = (t.headingDeg - n.headingDeg + 540) % 360 - 180;
        if (d && Math.abs(d) >= minTurnDeg) delta.turnedDeg = round(d);
      }
      for (const k of ['vehicle','driver']) if (n[k] !== t[k]) delta[k + 'Reports'] = [n[k] ?? null,t[k] ?? null];
      if (Object.keys(delta).length) changed.push({handle:h,...delta});
    }
    for (const h of b.keys()) if (!a.has(h)) newlySeen.push(h);
    return {compared,changed,newlySeen,notResampled,ambiguous,playerChanged:before.me.handle !== after.me.handle,
      sampleOnly:true, note:'Endpoints only; same handle and model can be reused. No creation/deletion inference. Null means no report, not a proven exit or empty seat.'};
  }
  return {into:{world:{survey,select,changes}}};
}
