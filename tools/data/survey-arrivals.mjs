// node tools/data/survey-arrivals.mjs plan                 lists every arrival point, in an order that saves streaming
// node tools/data/survey-arrivals.mjs run [--seconds 60]   goes to those nobody has done yet, nearest first (needs the game)
// node tools/data/survey-arrivals.mjs merge                one line per site, judged, and the totals
// node tools/data/survey-arrivals.mjs again <words>        forgets the results whose verdict holds one of the words
// node tools/data/survey-arrivals.mjs repair [--seconds 60] looks for a better point where a visit failed: the doorways of
//                                                     the interior, its rooms, the pavement (needs the game)
// node tools/data/survey-arrivals.mjs ways [--seconds 60] [--only <words>] [--long | --budget <seconds a point>] looks harder where no road or doorway was reached (arrival-ways.mjs):
//                                                     through the door beside the point, to more roads, in legs; and where nobody
//                                                     could stand, at the other places the same interior stands (needs the game)
// node tools/data/survey-arrivals.mjs export               writes inventory.jsonl (every point: status, floor, layers, way out, reason),
//                                                     data/arrivals-<build>.json and openings-survey-<build>.json,
//                                                     which mcp/knowledge/build.mjs --facts and world.openings read
//
// run --openings measures the doorways and windows around each site as well: twice the time.
// Each takes --dir <folder>, where the visits are kept: build/arrival-survey when it is not given.
//
// Goes to every place and interior by the call an agent uses (me.goto with the record), and measures how the player
// stands there (world.footing). Any number of runs can go on at once, each in its own game: a run claims ten
// neighbouring sites at a time, writes a line per site as it is done, and stops when its time is up. What was measured
// is kept as it came; what it means is decided at the merge, so a better rule needs no new visit.
import fs from 'node:fs';
import path from 'node:path';
import { LanguageHost } from '../../mcp/lang/host.mjs';
import { joaat } from '../../mcp/natives.mjs';
import { rotate } from '../../mcp/knowledge/assets.mjs';
import { allOpenings, openingKey, openingsOf, surveyFile } from '../../mcp/knowledge/openings.mjs';
import { arrivalsFile } from '../../mcp/knowledge/arrivals.mjs';
import { interiorHash } from '../../mcp/knowledge/name-hash.mjs';
import { WAYS } from './arrival-ways.mjs';

const ROOT = path.resolve(import.meta.dirname, '..', '..');
const [what = 'merge', ...rest] = process.argv.slice(2);
const opt = (n, d) => { const i = rest.indexOf('--' + n); return i < 0 ? d : rest[i + 1]; };
const DIR = path.resolve(ROOT, opt('dir', 'build/arrival-survey'));
const PLAN = path.join(DIR, 'plan.json'), CLAIMS = path.join(DIR, 'claims'), TRIES = path.join(DIR, 'tries');
const CHUNK = 10, STALE_MS = 240000;
// What openings were measured with. 2: lines that stop at glass, doors told by the game's own records. Older rows call a shut
// glass door a doorway: they are not exported.
const OPENING_RULES = 2;
const json = f => JSON.parse(fs.readFileSync(f, 'utf8'));
const pointOf = r => r.arrival || r.coords || r.pos;
const modeOf = r => (/^map label|^location centre/.test(r.arrivalKind || 'map label') ? 'label' : /^inside/.test(r.arrivalKind) ? 'inside' : 'entrance');
const keyOf = r => `${modeOf(r)}@${pointOf(r).map(v => v.toFixed(1)).join()}`;
const flat = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const dist3 = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

const records = () => json(path.join(ROOT, 'mcp/knowledge/data/facts.json')).records.filter(r => (r.kind === 'place' || r.kind === 'interior') && pointOf(r));

export function plan(list) {
  const sites = new Map();
  for (const r of list) {
    const key = keyOf(r), s = sites.get(key) || { key, mode: modeOf(r), at: pointOf(r), records: [] };
    s.records.push([r.kind, r.id, r.name]); sites.set(key, s);
  }
  // From each site to the nearest one left: most steps are then inside what the game has loaded already.
  const left = [...sites.values()], tour = [left.shift()];
  while (left.length) {
    const c = tour.at(-1).at; let b = 0;
    for (let i = 1; i < left.length; i++) if (flat(left[i].at, c) < flat(left[b].at, c)) b = i;
    tour.push(left.splice(b, 1)[0]);
  }
  return tour;
}

function results(of = 'sites') {
  const out = new Map();
  if (!fs.existsSync(DIR)) return out;
  for (const f of fs.readdirSync(DIR).filter(f => f.startsWith(of + '-') && f.endsWith('.jsonl')))
    for (const l of fs.readFileSync(path.join(DIR, f), 'utf8').split('\n')) {
      if (!l) continue;
      let r; try { r = JSON.parse(l); } catch { continue; }  // a line cut off when the run was stopped
      if (!out.has(r.key) || out.get(r.key).ts < r.ts) out.set(r.key, r);
    }
  for (const [k, r] of out) if (r.forget) out.delete(k);
  return out;
}

// Whether a point lies in the box the files give an interior, where the map places it. The game's own number for an
// interior cannot say which one it is: it is in none of the files, and one number covers an elevator and the floors it serves.
export function inBox(p, box, place, margin = 0.7) {
  const [x, y, z, w] = place.rot, l = rotate([-x, -y, -z, w], p.map((v, i) => v - place.pos[i]));
  return l.every((v, i) => v >= box[0][i] - margin && v <= box[1][i] + margin);
}
let shapes = null;
function inOwn(id, p) {
  const raw = f => json(path.join(ROOT, 'mcp/knowledge/raw/game', f));
  shapes ??= { types: raw('types.json').interiors, placed: raw('placements.json').placements };
  const k = '0x' + (joaat(id) >>> 0).toString(16).toUpperCase().padStart(8, '0'), box = shapes.types[k]?.box;
  return box ? (shapes.placed[k] || []).some(i => inBox(p, box, i)) : null;
}

// What a visit means. problems: what is wrong; good: none of it.
export function verdict(site, r, own = inOwn) {
  if (r.crash) return { good: false, problems: [`the game ended during ${r.crash} visits`] };
  if (r.error) return { good: false, problems: ['no arrival: ' + r.error] };
  const f = r.footing, problems = [...(f?.problems || ['not measured'])];
  const ground = f?.way?.to === 'open ground';
  if (ground && f.interior && !problems.some(p => /closed interior/.test(p))) problems.push('only the floor of a closed interior in reach: no way out found');
  if (f && f.state !== 'verified') problems.push('not measured in full');
  if (r.health && r.health[1] < Math.min(100, r.health[0]) * 0.8) problems.push(`was hurt there: health ${Math.round(r.health[0])} before, ${Math.round(r.health[1])} after`);
  if (site.mode === 'entrance') {
    if (Math.abs(r.surfaceZ - site.at[2]) > 0.8) problems.push(`wrong level: ${(r.surfaceZ - site.at[2]).toFixed(1)} m from the door's floor`);
    if (flat(r.pos, site.at) > 3) problems.push(`${flat(r.pos, site.at).toFixed(1)} m from the door`);
  } else if (site.mode === 'inside') {
    if (!f?.interior) problems.push('wrong level: not inside an interior');
    else for (const [, id] of site.records.filter(x => x[0] === 'interior')) { const is = own(id, r.pos); if (!is) problems.push(is === null ? 'the files give no box for the interior: which one it is, is not known' : 'in another interior: outside the box of the one asked for'); }
  } else if (r.surface === 'roof') {
    // "roof" is any surface with room under it: a plaza over a basement is one, and lies at the height of the street.
    const street = r.streetZ ?? Number(/street around it lies at (-?[\d.]+)/.exec(r.chosenBy || '')?.[1] ?? NaN);
    if (!(Math.abs(r.surfaceZ - street) <= 1.5)) problems.push('wrong level: on a roof');
  }
  // Stands well outdoors, but neither a road nor a doorway was reached: true, and less than proven.
  return { good: !problems.length, problems, ...(ground && !problems.length ? { limited: true } : {}) };
}

// A repair counts when it is the place: at its height, not in an elevator's shaft, and with a way out.
export const repaired = (site, found) => !!found && !(found.footing?.interior && found.footing.way?.to === 'open ground') && !/shaft|elev/i.test(found.from) &&
  (site.mode === 'label' || found.kind !== 'street' || Math.abs(found.pos[2] - site.at[2]) <= 3);

// Points that may be better than the one that failed, best first, from the game's own data.
export function candidates(site, recs, rows, measured) {
  const out = [], own = recs.filter(r => r.kind === 'interior'), list = own.length ? own : (site.records.flatMap(x => rows.get(x[0] + ':' + x[1])?.interiors || []).map(id => rows.get('interior:' + id)).filter(Boolean));
  const add = (pos, kind, from, layer) => { if (!out.some(c => dist3(c.pos, pos) < 0.7)) out.push({ pos: pos.map(v => Math.round(v * 100) / 100), kind, from, layer }); };
  const low = Math.min(...list.map(r => r.floors?.[0]?.z ?? Infinity)), ways = [];
  for (const r of list.slice(0, 6)) for (const o of openingsOf(r.id)) {
    const c = r.origin || r.pos; if (!c || flat(o.pos, c) > 120) continue;
    const m = measured.get(openingKey(o));
    if (m && m.walkable && m.highestStepM === undefined ? true : m ? m.walkable : o.files === 'door' || o.files === 'opening') ways.push({ o, m, id: r.id, rank: (m ? 0 : 1) + (o.pos[2] - low > 2 ? 2 : 0) + (o.files === 'door' ? 0 : 0.4) + flat(o.pos, site.at) / 100 });
  }
  for (const w of ways.sort((a, b) => a.rank - b.rank).slice(0, 5)) {
    const p = w.m?.standAt || [w.o.pos[0] + w.o.out[0], w.o.pos[1] + w.o.out[1], w.o.pos[2]];
    add(p, 'entrance', `outside a ${w.m ? w.m.kind + ' measured open to walk through' : w.o.files} of interior ${w.id}`, 'nearest');
  }
  if (site.mode !== 'label') for (const r of list.slice(0, 2)) for (const c of (r.roomPoints || []).filter(c => !/shaft|elev/i.test(c.name)).slice(0, 3)) add(c.centre, 'inside', `the middle of ${c.name}, interior ${r.id}`, 'inside');
  return out.slice(0, 8);
}

async function run(repair = false) {
  const until = Date.now() + Number(opt('seconds', 60)) * 1000, tag = `${process.pid}-${Date.now().toString(36)}`;
  for (const d of [CLAIMS, TRIES]) fs.mkdirSync(d, { recursive: true });
  const rec = new Map(records().map(r => [r.kind + ':' + r.id, r])), stage = repair ? 'repairs' : 'sites', visits = repair ? results() : null, measured = repair ? results('openings') : null;
  const sites = json(PLAN).filter(s => !repair || (visits.has(s.key) && !verdict(s, visits.get(s.key)).good)), file = path.join(DIR, `${stage}-${tag}.jsonl`), ways = path.join(DIR, `openings-${tag}.jsonl`);
  const chunks = Array.from({ length: Math.ceil(sites.length / CHUNK) }, (_, i) => sites.slice(i * CHUNK, (i + 1) * CHUNK));
  const host = new LanguageHost(), go = (code, s) => host.run(code, { timeoutMs: s * 1000 }).catch(e => ({ ok: false, error: e.message }));
  const hello = await go('return { pos: await me.pos(), build: (await game.status()).build ?? null }', 15);
  if (!hello.ok) { console.log('no game: ' + hello.error); process.exit(1); }
  // levels: the free places in the game's store for what it draws, as the addon read them on each arrival.
  let at = hello.value.pos, n = 0; const levels = [];
  const claim = i => {
    const f = path.join(CLAIMS, stage + i);
    try { fs.writeFileSync(f, tag, { flag: 'wx' }); return true; }
    catch { try { if (Date.now() - fs.statSync(f).mtimeMs < STALE_MS) return false; fs.rmSync(f); fs.writeFileSync(f, tag, { flag: 'wx' }); return true; } catch { return false; } }
  };
  // Not another site when it could not be finished in the time left: a lane is shared.
  while (Date.now() < until - 12000) {
    const done = results(stage); if (repair) for (const s of sites) { const r = done.get(s.key); if (r?.found && !repaired(s, r.found)) done.delete(s.key); }
    const open = chunks.map((c, i) => [i, c.filter(s => !done.has(s.key))]).filter(x => x[1].length)
      .sort((a, b) => Math.min(...a[1].map(s => flat(s.at, at))) - Math.min(...b[1].map(s => flat(s.at, at))));
    const mine = open.find(([i]) => claim(i));
    if (!mine) { console.log(open.length ? 'the rest is claimed by other runs' : 'every site is done'); break; }
    try {
      const todo = mine[1];
      while (todo.length && Date.now() < until - 12000) {
        todo.sort((a, b) => flat(a.at, at) - flat(b.at, at));
        const s = todo.shift(), t0 = Date.now(), r = rec.get(s.records[0].slice(0, 2).join(':')), tryFile = path.join(TRIES, stage + '-' + encodeURIComponent(s.key).slice(0, 80));
        const put = o => fs.appendFileSync(file, JSON.stringify({ key: s.key, ts: Date.now(), ms: Date.now() - t0, build: hello.value.build, ...o }) + '\n');
        // A file is there while a site is being visited: one left behind means the game or the run ended in it.
        const before = fs.existsSync(tryFile) ? Number(fs.readFileSync(tryFile, 'utf8')) : 0;
        if (!r) { put({ error: 'the record is no longer in the knowledge base' }); continue; }
        if (before >= 2) { put({ crash: before }); continue; }
        fs.writeFileSync(tryFile, String(before + 1));
        if (repair) {
          const list = candidates(s, s.records.map(x => rec.get(x[0] + ':' + x[1])).filter(Boolean), rec, measured);
          const v = await go(`const list = ${JSON.stringify(list)}, at = ${JSON.stringify(s.at)}, tried = [], t0 = Date.now(); let left;
            const stand = async c => { let g; try { g = await me.teleport(c.pos, { layer: c.layer }); } catch (e) { tried.push([c.from, e.message.slice(0, 160)]); return null; }
              const f = await world.footing(me, { settleS: 2 }); const off = Math.hypot(f.pos[0] - c.pos[0], f.pos[1] - c.pos[1]), dz = g.surface ? g.surface.z - c.pos[2] : 0;
              if (f.good && !(f.interior && f.way && f.way.to === "open ground") && Math.abs(dz) <= 1 && off < 3 && (c.kind !== "inside" || f.interior)) return { ...c, pos: [f.pos[0], f.pos[1], f.floor.z], surface: g.surface?.kind, footing: f };
              tried.push([c.from, ...f.problems, Math.abs(dz) > 1 ? "level " + dz.toFixed(1) : "", c.kind === "inside" && !f.interior ? "not inside" : ""].filter(Boolean)); return null; };
            for (const c of list) { if (Date.now() - t0 > 45000) break; const r = await stand(c); if (r) return { found: r, tried }; }
            // The pavement: the game's own safe place for a person near the point, then beside the nearest road.
            const near = await me.pos(); if (Math.hypot(near[0] - at[0], near[1] - at[1]) > 60) await me.teleport([at[0], at[1]], { layer: "street" }).catch(e => tried.push(["the street under the point", e.message.slice(0, 160)]));
            const spots = []; for (const pavement of [true, false]) { const r = await native.call("GET_SAFE_COORD_FOR_PED", at, pavement, { buf: 24 }, 0).catch(() => null);
              if (r?.bufs && (r.value === true || r.result === true || r.value === 1)) { const b = r.bufs[0].hex, f32 = i => { const u = new Uint8Array(4); for (let k = 0; k < 4; k++) u[k] = parseInt(b.substr((i + k) * 2, 2), 16); return new DataView(u.buffer).getFloat32(0, true); }; spots.push([f32(0), f32(4), f32(8)]); } }
            const st = await world.street(at).catch(() => null); if (st?.node) spots.push(st.node.pos);
            for (const [i, p] of spots.entries()) { if (Math.hypot(p[0] - at[0], p[1] - at[1]) > 150) { tried.push(["pavement", "over 150 m away"]); continue; }
              if (${s.mode !== 'label'} && Math.abs(p[2] - at[2]) > 2) { tried.push(["pavement", "on another level"]); continue; }
              const r = await stand({ pos: p, kind: "street", from: i < spots.length - 1 || !st?.node ? "the game's own safe place for a person nearest the point" : "the nearest road", layer: "nearest" }); if (r) return { found: r, tried }; }
            return { found: null, tried };`, 75);
          if (!v.ok && /pipe|not running|no answer|disconnect|GameLost|connection|went away|is gone/i.test(v.error)) { console.log('the game is gone at ' + s.key + ': ' + v.error); process.exit(1); }
          fs.rmSync(tryFile, { force: true });
          put(v.ok ? v.value : { found: null, error: String(v.error).slice(0, 400) }); if (v.ok && v.value.found) at = v.value.found.pos; n++; continue;
        }
        const v = await go(`const h0 = await me.health(); if (h0 < 100) await me.heal(); const g = await me.goto(${JSON.stringify(r)}); const stood = (g.timings?.watchMs || 0) / 1000;
          const [f, o] = await Promise.all([world.footing(me, { settleS: Math.max(0.5, 2 - stood) }), ${rest.includes('--openings') ? 'world.openings(me, { radius: 40, max: 60 }).catch(e => ({ error: e.message }))' : '({})'}]);
          return { g, f, stood, hurt: [h0, await me.health()], o: o.openings ? o.openings.filter(x => x.from === "measured now") : o.error };`, 75);
        if (!v.ok && /pipe|not running|no answer|disconnect|GameLost|connection|went away|is gone/i.test(v.error)) { console.log('the game is gone at ' + s.key + ': ' + v.error); process.exit(1); }
        fs.rmSync(tryFile, { force: true });
        if (v.ok) {
          const { g, f, stood, o, hurt } = v.value; at = f.pos;
          if (Array.isArray(o)) for (const x of o) fs.appendFileSync(ways, JSON.stringify({ key: openingKey({ id: x.interior, pos: x.pos }), ts: Date.now(), build: hello.value.build, from: s.key, rules: OPENING_RULES, kind: x.kind, walkable: x.walkable, locked: x.locked, blockedBy: x.blockedBy, fitsM: x.fitsM, stepM: x.stepM, highestStepM: x.highestStepM, standAt: x.standAt, standRoom: x.standRoom, closedBy: x.closedBy }) + '\n');
          if (g.drawnRoom) levels.push(g.drawnRoom);
          put({ pos: f.pos, drawnRoom: g.drawnRoom, surface: g.surface, surfaceZ: g.surfaceZ, streetZ: g.streetZ, layers: g.layers, state: g.state, arrivedBy: g.arrivedBy, chosenBy: g.chosenBy, warnings: g.warnings, timings: g.timings, stoodS: stood + f.watchedS, health: hurt, footing: f });
        } else put({ error: String(v.error).slice(0, 700) });
        n++;
      }
    } finally { fs.rmSync(path.join(CLAIMS, stage + mine[0]), { force: true }); }
  }
  if (levels.length) console.log(`free in the store for what is drawn: ${levels[0].start} at the start, ${levels.at(-1).left} at the end, ${Math.min(...levels.map(l => l.lowest))} at the least`);
  console.log(`${n} sites, ${results(stage).size} of ${sites.length} ${repair ? 'failed ones looked at' : 'done in all'}`);
  merge(false);
}

// Points to try for a site, in order: where it stood well already, then its own candidates, then the doorways of every
// other place the same interior stands in the map.
const WAY_FAULT = /no way out|way out could not be measured/;
const sound = (site, r) => !!r && !r.error && !r.crash && verdict(site, r).problems.every(p => WAY_FAULT.test(p));
export const unproven = (site, r, fix) => { const v = r && verdict(site, r), better = r && !v.good && repaired(site, fix?.found), f = v?.good ? r.footing : better ? fix.found.footing : null; return !!r && f?.way?.to !== 'road' && f?.way?.to !== 'doorway'; };
function wayPoints(s, r, fix, rec, measured) {
  const v = verdict(s, r), out = [];
  if (!v.good && repaired(s, fix?.found)) out.push({ pos: fix.found.pos, from: fix.found.from, kind: fix.found.kind });
  else if (sound(s, r)) out.push({ pos: [r.footing.pos[0], r.footing.pos[1], r.footing.floor.z] });
  // A place known by its map label only: what is wrong is the point itself, so the floors around it come first.
  if ((out.length && v.good) || s.mode === 'label') return out.slice(0, v.good ? 1 : 0);
  const recs = s.records.map(x => rec.get(x[0] + ':' + x[1])).filter(Boolean);
  for (const c of candidates(s, recs, rec, measured)) out.push(c);
  const others = new Map();
  for (const id of new Set(recs.flatMap(x => (x.kind === 'interior' ? [x.id] : x.interiors || [])))) for (const o of openingsOf(id)) { if (flat(o.at, s.at) < 60 || !['door', 'opening'].includes(o.files)) continue; const k = o.at.join(); (others.get(k) || others.set(k, []).get(k)).push(o); }
  for (const list of [...others.values()].slice(0, 6)) { const o = list.sort((a, b) => (a.files === 'door' ? 0 : 1) - (b.files === 'door' ? 0 : 1))[0]; out.push({ pos: [o.pos[0] + o.out[0], o.pos[1] + o.out[1], o.pos[2]], kind: 'entrance', from: `outside a ${o.files} of the same interior, ${o.id}, where it stands at ${o.at.map(Math.round).join(', ')}`, elsewhere: true }); }
  return out.slice(0, 10);
}

// The rooms of a site's interior, and the number the game knows it by.
function ownRooms(s, rec) {
  const r = s.records.map(x => rec.get(x[0] + ':' + x[1])).find(r => r?.kind === 'interior' && r.roomPoints?.length);
  return r ? { hash: interiorHash(r.id), centres: r.roomPoints.filter(c => !/shaft|elev/i.test(c.name)).slice(0, 6).map(c => c.centre) } : null;
}

async function ways() {
  const until = Date.now() + Number(opt('seconds', 60)) * 1000, tag = `${process.pid}-${Date.now().toString(36)}`, only = opt('only', null), long = rest.includes('--long'), budget = Number(opt('budget', long ? 95 : 48)) * 1000;
  fs.mkdirSync(CLAIMS, { recursive: true });
  const rec = new Map(records().map(r => [r.kind + ':' + r.id, r])), visits = results(), fixes = results('repairs'), measured = results('openings'), file = path.join(DIR, `ways-${tag}.jsonl`);
  const blockedFile = path.join(DIR, 'blocked.json'), blocked = fs.existsSync(blockedFile) ? json(blockedFile) : {};
  const open = json(PLAN).filter(s => unproven(s, visits.get(s.key), fixes.get(s.key)) && !s.records.some(x => blocked[x[1]]) && (!only || new RegExp(only).test(s.records.map(x => x[1]).join(' '))));
  const host = new LanguageHost(), go = (code, sec) => host.run(code, { timeoutMs: sec * 1000 }).catch(e => ({ ok: false, error: e.message }));
  const hello = await go('return { pos: await me.pos(), build: (await game.status()).build ?? null }', 15);
  if (!hello.ok) { console.log('no game: ' + hello.error); process.exit(1); }
  let at = hello.value.pos, n = 0;
  while (Date.now() < until - 20000) {
    const done = results('ways'), left = open.filter(s => !done.has(s.key)).sort((a, b) => flat(a.at, at) - flat(b.at, at));
    const s = left.find(s => { const f = path.join(CLAIMS, 'ways' + encodeURIComponent(s.key).slice(0, 80)); try { if (fs.existsSync(f) && Date.now() - fs.statSync(f).mtimeMs > STALE_MS + budget) fs.rmSync(f); fs.writeFileSync(f, tag, { flag: 'wx' }); return true; } catch { return false; } });
    if (!s) { console.log(left.length ? 'the rest is claimed by other runs' : 'every open site is done'); break; }
    const claim = path.join(CLAIMS, 'ways' + encodeURIComponent(s.key).slice(0, 80)), t0 = Date.now(), list = wayPoints(s, visits.get(s.key), fixes.get(s.key), rec, measured);
    const doorsFar = allOpenings().filter(o => o.files === 'door' || o.files === 'opening').map(o => [o.pos[0] + o.out[0] * 1.3, o.pos[1] + o.out[1] * 1.3, o.pos[2]]);
    const byPoint = list.map(c => doorsFar.filter(d => flat(d, c.pos) < 1500).sort((a, b) => flat(a, c.pos) - flat(b, c.pos)).slice(0, 60));
    const v = await go(`${WAYS}
      const list = ${JSON.stringify(list)}, far = ${JSON.stringify(byPoint)}, fails = [], t0 = Date.now(), site = ${JSON.stringify(s.at)}, label = ${s.mode === 'label'}; let best = null;
      // Beside the point: every floor one can stand on within 25 m, at its height unless only a map label is known.
      const beside = async () => { if (label) { for (const d of [0, 40, -40]) if (await me.teleport([site[0] + d, site[1]], { layer: "street" }).then(() => true, () => false)) break; } else await me.teleport([site[0], site[1], site[2] + 1], { layer: "nearest" }).catch(() => {}); await sleep(label ? 2500 : 800); const out = [];
        for (const [r, k] of label ? [[0, 1], [4, 6], [10, 6], [22, 8], [35, 8], [50, 10]] : [[0, 1], [4, 6], [10, 6], [22, 6]]) for (let i = 0; i < k; i++) { const x = site[0] + r * Math.cos(i * 2 * Math.PI / k), y = site[1] + r * Math.sin(i * 2 * Math.PI / k), g = await world.surfaces([x, y]).catch(() => null);
          for (const l of g?.layers || []) if (l.standable !== false && l.kind !== "water" && !(l.headroomM < 1.9) && (label ? l.z > 0.4 : Math.abs(l.z - site[2]) <= 1.5)) out.push({ pos: [x, y, l.z], kind: label ? "street" : "entrance", from: "a floor " + r + " m from the point on file, found by looking around it", kindOf: l.kind }); }
        return out.filter((c, i) => out.findIndex(d => flat(d.pos, c.pos) < 3 && Math.abs(d.pos[2] - c.pos[2]) < 1) === i).sort((a, b) => (label ? a.pos[2] - b.pos[2] : 0)).slice(0, 5); };
      // Every floor of the interior itself, whatever its height on file: the game says which interior a floor belongs to.
      const own = ${JSON.stringify(ownRooms(s, rec))}, ownFloors = async () => { const out = []; if (!own) return out; await me.teleport([own.centres[0][0], own.centres[0][1], own.centres[0][2] + 1], { layer: "nearest" }).catch(() => {}); await sleep(1500);
        for (const c of own.centres) for (const [dx, dy] of [[0, 0], [1.6, 0], [-1.6, 0], [0, 1.6], [0, -1.6]]) { const g = await world.surfaces([c[0] + dx, c[1] + dy]).catch(() => null), ids = new Set((g?.interiors || []).filter(i => Number(i.nameHash) === own.hash).map(i => i.id));
          for (const l of g?.layers || []) if (l.kind === "interior" && l.interior && ids.has(l.interior.id ?? l.interior) && l.standable !== false && !(l.headroomM < 1.9)) out.push({ pos: [c[0] + dx, c[1] + dy, l.z], kind: "inside", from: "a floor of the interior itself, " + (Math.abs(l.z - site[2]) < 0.5 ? "at" : r1(l.z - site[2]) + " m from") + " the height on file", own: true }); }
        return out.filter((c, i) => out.findIndex(d => flat(d.pos, c.pos) < 4 && Math.abs(d.pos[2] - c.pos[2]) < 1) === i).slice(0, 7); };
      let looked = 0;
      for (let i = 0; ; i++) { if (i >= list.length) { if (looked > 1 || (best && !own && !label)) break; list.push(...(looked++ ? (best && !label ? [] : await beside()) : await ownFloors()).sort((a, b) => (label ? a.pos[2] - b.pos[2] : 0))); if (i >= list.length) { i--; continue; } } const c = list[i]; if (Date.now() - t0 > ${budget - 10000}) break;
        let g; try { g = await me.teleport(c.pos, { layer: c.layer || "nearest" }); } catch (e) { fails.push([c.from || "the point", e.message.slice(0, 160)]); continue; }
        const f = await world.footing(me, { settleS: 1.5, way: false }), dz = f.floor ? f.floor.z - c.pos[2] : 99, off = Math.hypot(f.pos[0] - c.pos[0], f.pos[1] - c.pos[1]);
        if (!f.good || Math.abs(dz) > 1 || off > 3) { fails.push([c.from || "the point", ...f.problems, "level " + dz.toFixed(1)]); continue; }
        // An interior's box holds the ground over it too: what counts is the interior the player is in.
        const mine = own ? Number(f.interior?.nameHash) === own.hash : null;
        if (mine === false && (c.own || c.kind === "inside" || f.interior)) { fails.push([c.from || "the point", f.interior ? "in another interior: " + (f.interior.name || f.interior.nameHash) : "outside, not in the interior asked for"]); continue; }
        const l = await leave(far[i] || far[0] || ${JSON.stringify(doorsFar.filter(d => flat(d, s.at) < 1500).sort((a, b) => flat(a, s.at) - flat(b, s.at)).slice(0, 60))}, Math.max(12000, ${budget}${s.mode === 'label' && budget < 1e5 ? ' * 0.35' : ''} - (${s.mode === 'label' ? '0' : 'Date.now() - t0'}))), row = { ...c, pos: [f.pos[0], f.pos[1], f.floor.z], surface: g.surface?.kind, footing: f, ...l };
        if (l.way) return { found: row, fails }; best ||= row; fails.push([c.from || "the point", "no way out", ...l.tried.slice(-3)]); }
      return { found: null, stood: best, fails };`, Math.round(budget / 1000) + 55);
    if (!v.ok && /pipe|not running|no answer|disconnect|GameLost|connection|went away|is gone/i.test(v.error)) { fs.rmSync(claim, { force: true }); console.log('the game is gone at ' + s.key + ': ' + v.error); process.exit(1); }
    fs.appendFileSync(file, JSON.stringify({ key: s.key, ts: Date.now(), ms: Date.now() - t0, build: hello.value.build, ...(v.ok ? v.value : { found: null, error: String(v.error).slice(0, 400) }) }) + '\n');
    fs.rmSync(claim, { force: true }); n++; at = s.at;
    const w = v.value?.found?.way; console.log(s.records[0][1], w ? `${w.to} ${w.lengthM} m${w.walked ? ' walked' : ''}${w.openedByCall ? ' (opened by call)' : ''}${w.legs ? ` in ${w.legs} legs` : ''}${w.lift ? ` BY LIFT ${w.lift.rodeM} m` : ''}${v.value.found.from ? ' FROM ' + v.value.found.from : ''}` : 'none: ' + JSON.stringify(v.value?.stood ? [v.value.stood.doors, v.value.stood.tried?.slice(-3), v.value.stood.gotM] : v.value?.fails || v.error).slice(0, 420), Date.now() - t0 + ' ms');
  }
  console.log(`${n} sites looked at; ${open.filter(s => results('ways').has(s.key)).length} of ${open.length} in all`);
}

function merge(list = true) {
  const sites = json(PLAN), done = results(), kinds = {}, lines = []; let good = 0, ms = 0, limited = 0;
  for (const s of sites) {
    const r = done.get(s.key); if (!r) continue;
    const v = verdict(s, r); ms += r.ms; v.good && good++; v.limited && limited++;
    lines.push(JSON.stringify({ ...s, ...v, ...r }));
    for (const p of new Set(v.problems.map(p => p.replace(/^no arrival: /, 'no arrival: ').replace(/-?\d+(\.\d+)?/g, 'N').slice(0, 60)))) (kinds[p] ||= []).push(s.records[0][2] + ' ' + s.records[0][1]);
  }
  fs.writeFileSync(path.join(DIR, 'arrivals.jsonl'), lines.join('\n') + '\n');
  console.log(`${good} good (${limited} of them with open ground only: no road or doorway reached) of ${lines.length} visited, ${sites.length} in all; ${Math.round(ms / Math.max(1, lines.length))} ms each`);
  if (list) for (const [k, v] of Object.entries(kinds).sort((a, b) => b[1].length - a[1].length)) console.log(`${String(v.length).padStart(5)}  ${k}   e.g. ${v.slice(0, 3).join(' · ')}`);
}

// Points that are no place to arrive at in free play, whatever the survey does: not a fault of the point on file.
const byDesign = (site, problems) => (site.at[2] >= 250 || site.at[2] < -60 ? 'its files put it at a stand-in point away from the map: the game brings it in for a mission only' : /in water/.test(problems) ? 'it lies in the water' : null);

// Why nobody can stand at a site, in words an agent can use. What was tried stays in the survey's own files.
function reason(site, r, fix) {
  const p = verdict(site, r).problems.join('; ');
  const cause = byDesign(site, p) || (/no-ground|no surface streamed/.test(p) ? 'the game streams no ground there in free play' : /store for what it draws/.test(p) ? 'arriving there fills the store the game keeps what it draws in' : /not inside an interior|no floor inside|no layer/.test(p) ? 'the interior is sealed or not loaded in free play' : /wrong level: -?\d/.test(p) && Math.abs(r.surfaceZ - site.at[2]) > 3 ? 'nothing one can stand on is at its height in free play' : /no way out/.test(p) ? 'one can stand there, but there is no way out on foot' : 'no point near it can be stood on well');
  return `${cause} (${p.slice(0, 200)}${fix?.tried?.length ? `; ${fix.tried.length} other points tried` : ''})`;
}

// Whose fault a failure is. The game's only where it was measured, and after other points were tried too: nothing to
// stand on within 3 m of the height the files give, or an upper floor that no way on foot leads out of. Else ours.
export function whose(site, r, fix) {
  if (!fix) return { by: 'ours', group: 'no other point tried yet' };
  const z = site.at[2], levels = (r.layers || []).filter(l => !/^water/.test(l)).map(l => Number(/(-?[\d.]+)$/.exec(l)?.[1])).filter(Number.isFinite), f = r.footing;
  if (site.mode !== 'label' && !r.error && levels.length && levels.every(l => Math.abs(l - z) > 3)) return { by: 'game', group: 'nothing at that height in free play' };
  if (f?.interior && (!f.way || f.way.to === 'open ground') && Math.abs(f.floor.z - z) <= 1.5 && levels.some(l => l < f.floor.z - 3)) return { by: 'game', group: 'an upper floor with no way out on foot' };
  if (r.error) return { by: 'ours', group: 'the player was not set down there' };
  if (f?.interior && (!f.way || f.way.to === 'open ground')) return { by: 'ours', group: 'at street level or below, no way out on foot found' };
  return { by: 'ours', group: site.mode === 'label' ? 'only the name on the map to go by, and no better point found' : 'the height or the place in the files is a little off, and no better point found' };
}

// A point found inside must be in the interior asked for; one beside an entrance may be outdoors, or in that interior.
export function rightRoom(site, found) {
  const ids = site.records.filter(x => x[0] === 'interior').map(x => x[1]), h = found.footing?.interior?.nameHash;
  if (!found.from || !ids.length) return true;
  return h ? ids.some(id => interiorHash(id) === Number(h)) : !(/^a floor of the interior/.test(found.from) || found.kind === 'inside');
}

// The way out as the facts keep it: what it leads to, how long it is, and how it was shown.
export const wayOf = w => ({ to: w.to, lengthM: w.lengthM, ...(w.walked ? { walked: true } : {}), ...(w.legs ? { legs: w.legs } : {}), ...(w.lift ? { lift: w.lift } : {}), ...(w.openedByCall ? { openedByCall: true, wasLocked: w.wasLocked, door: w.door } : {}), ...(w.to === 'boat' ? { walkM: w.walkM, sailedM: w.sailedM } : {}) });

// Every point of the plan has a row, visited or not. status: good; weaker (stands well, but only open ground was reached, no
// road or doorway); by design (byDesign says why); failed (why); not visited.
// blocked: { "<interior id>": proof } from the folder of the survey (blocked.json): what was measured where the game itself has
// nothing to arrive at, such as a part of the map that is off in free play and brings the interior when it is asked for.
function exportData() {
  const wayRows = results('ways'), blockedFile = path.join(DIR, 'blocked.json'), blocked = fs.existsSync(blockedFile) ? json(blockedFile) : {};
  const visits = results(), fixes = results('repairs'), build = [...visits.values()].find(r => r.build)?.build, out = {}, n = {}, inventory = [];
  if (!build) throw new Error('no visit names the game build');
  for (const s of json(PLAN)) {
    const r = visits.get(s.key), fix = fixes.get(s.key), v = r && verdict(s, r), better = !!r && !v.good && repaired(s, fix?.found), f = v?.good ? r.footing : better ? fix.found.footing : null;
    // What the harder search found takes the place of both: there the way out was shown, and the footing measured again.
    const w = unproven(s, r, fix) ? wayRows.get(s.key) : null, hit = w?.found?.way && w.found.footing?.good && rightRoom(s, w.found) ? w.found : null;
    const stood = hit ? { pos: hit.pos, level: hit.surface, way: wayOf(hit.way), ...(hit.from ? { from: hit.from, kind: hit.kind } : {}) } : f && { pos: better ? fix.found.pos : [f.pos[0], f.pos[1], f.floor.z], level: better ? fix.found.surface : r.surface, way: f.way && { to: f.way.to, lengthM: f.way.lengthM }, ...(better ? { from: fix.found.from, kind: fix.found.kind } : {}) };
    const proof = hit ? null : s.records.map(x => blocked[x[1]]).find(Boolean);
    const status = !r ? 'not visited' : hit ? (hit.way.openedByCall ? 'opened by call' : hit.way.to === 'boat' ? 'by boat' : hit.way.lift ? 'by lift' : 'good') : proof ? 'blocked by the game' : f ? (f.way?.to === 'open ground' ? 'weaker' : 'good') : byDesign(s, v.problems.join()) ? 'by design' : 'failed';
    const row = { status, ok: !!(hit || (f && !proof)), ...((!proof && stood) || (r ? { why: proof ? proof.why : reason(s, r, fix), ...(proof?.part ? { part: proof.part } : {}) } : {})) };
    n[status] = (n[status] || 0) + 1; if (hit?.from || (!hit && better)) n['of these, at a better point than the one on file'] = (n['of these, at a better point than the one on file'] || 0) + 1;
    for (const [kind, id] of s.records) out[`${kind}:${id}`] = row;
    // The whole inventory, for people: every layer found over the point, the floor stood on, the way out.
    const g = hit?.footing || f || r?.footing;
    inventory.push({ names: [...new Set(s.records.map(x => x[2]))], records: s.records.map(x => `${x[0]}:${x[1]}`), asked: s.at, as: s.mode, ...row, ...(proof ? { by: 'game', group: proof.group, proof: proof.measured } : status === 'failed' ? whose(s, r, fix) : {}), ...(w && !hit ? { lookedHarder: { doors: w.stood?.doors, tried: w.stood?.tried || w.fails, gotM: w.stood?.gotM, error: w.error } } : {}), ...(hit?.way.via ? { via: hit.way.via } : {}), ...(r?.layers ? { layers: r.layers } : {}), ...(g ? { floor: g.floor, interior: g.interior?.id ?? null, headroomM: g.headroomM, blockedSides: g.blockedSides } : {}), ...(r ? { visited: new Date(r.ts).toISOString() } : {}) });
  }
  fs.writeFileSync(arrivalsFile(build), JSON.stringify({ v: 1, build: String(build), made: new Date().toISOString(), sites: out }));
  fs.writeFileSync(path.join(DIR, 'inventory.jsonl'), inventory.map(x => JSON.stringify(x)).join('\n') + '\n');
  const openings = {}; let old = 0;
  for (const [k, { key, ts, from, build: _, rules, ...o }] of results('openings')) { if (rules === OPENING_RULES) openings[k] = o; else old++; }
  const measured = Object.keys(openings).length;
  if (measured) fs.writeFileSync(surveyFile(build), JSON.stringify({ v: 1, build: String(build), openings }));
  console.log(n, Object.keys(out).length, 'records;', measured, 'openings,', old, 'measured by older rules and left out');
}

if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) {
  fs.mkdirSync(DIR, { recursive: true });
  if (what !== 'plan' && !fs.existsSync(PLAN)) { console.log(`no plan in ${DIR}: run node tools/data/survey-arrivals.mjs plan first`); process.exit(1); }
  if (what === 'plan') {
    const list = records(), sites = plan(list); fs.writeFileSync(PLAN, JSON.stringify(sites));
    console.log(`${list.length} records (${list.filter(r => r.kind === 'place').length} places, ${list.filter(r => r.kind === 'interior').length} interiors), ${sites.length} different arrival points`);
  } else if (what === 'run' || what === 'repair') { await run(what === 'repair'); process.exit(0); }
  else if (what === 'ways') { await ways(); process.exit(0); }
  else if (what === 'export') exportData();
  else if (what === 'again') {
    const done = results(), re = new RegExp(rest.filter((w, i) => w !== '--dir' && rest[i - 1] !== '--dir').join('|'), 'i'), f = path.join(DIR, `sites-again-${Date.now()}.jsonl`); let n = 0;
    for (const s of json(PLAN)) { const r = done.get(s.key); const v = r && verdict(s, r); if (v && [...v.problems, v.limited ? 'open ground' : ''].some(p => re.test(p))) { fs.appendFileSync(f, JSON.stringify({ key: s.key, ts: Date.now(), forget: true }) + '\n'); n++; } }
    console.log(n + ' sites will be visited again');
  } else merge();
}
