// Arrival points as the running game showed them: tools/data/survey-arrivals.mjs goes to every place and interior and
// writes what it found to data/arrivals-<build>.json; this lays it over the records.
//
//   { v, build, made, sites: { "<kind>:<id>": row } }   row.status: good, weaker, by design, failed or not visited
//   row  { ok: true, pos: [x, y, z] feet height, level, way: { to, lengthM }, from?, kind? }
//        from: the point is not the one of the files but a better one, found near it, and where it comes from
//        way.openedByCall: only through a door that door.open() had to open; way.to 'boat': only over the water
//   row  { ok: false, why }   nobody can stand there on this build, and the reason
//
//        part: { name, hash } the part of the map that would bring it (REQUEST_IPL_HASH), off in free play
//
// On a record: arrivalLeaves where the way out is not one on foot ('boat', 'lift', 'door opened by door.open()');
// arrivalProven (a sentence) or arrivalException (the reason). A better point becomes the record's
// arrival; the old one stays as arrivalFiled. The file holds what this machine's game showed: it is not in the repository.
import fs from 'node:fs';

const DATA = new URL('./data/', import.meta.url);
export const arrivalsFile = build => new URL(`arrivals-${build}.json`, DATA);
export const surveyedBuilds = () => (fs.existsSync(DATA) ? fs.readdirSync(DATA) : []).map(f => /^arrivals-(\d+)\.json$/.exec(f)?.[1]).filter(Boolean).sort();

const door = w => `a doorway ${Math.round(w.lengthM)} m away, walked through`;
const wayText = w => (w ? (w.openedByCall ? `no way out by itself: ${w.lengthM < 1.5 ? 'the door beside it' : `a door ${Math.round(w.lengthM)} m away`} (${w.door || 'a door'}) is ${w.wasLocked ? 'locked' : 'shut'}, and was walked through after door.open()`
  : w.lift ? `by lift: ridden ${Math.abs(w.lift.rodeM)} m ${w.lift.rodeM < 0 ? 'down' : 'up'}, and from there ${wayText({ ...w, lift: undefined })}`
  : w.to === 'boat' ? `on the water: a boat put beside it was boarded ${Math.round(w.walkM)} m away and driven off; no road or doorway on foot` : w.walked ? door(w) : w.to === 'road' ? `a road ${Math.round(w.lengthM)} m away on foot` : w.to === 'doorway' ? `a doorway ${Math.round(w.lengthM)} m away on foot` : 'open ground around (no road or doorway was reached)') : null);

export function layArrivals(records, db) {
  const n = { proven: 0, weaker: 0, better: 0, exceptions: 0, notSurveyed: 0 };
  for (const r of records) {
    if (r.kind !== 'place' && r.kind !== 'interior') continue;
    const s = db.sites[`${r.kind}:${r.id}`];
    if (!s || s.status === 'not visited') { n.notSurveyed++; continue; }
    r.arrivalBuild = String(db.build); if (s.way?.openedByCall) r.arrivalLeaves = 'door opened by door.open()'; else if (s.way?.to === 'boat') r.arrivalLeaves = 'boat'; else if (s.way?.lift) r.arrivalLeaves = 'lift';
    if (!s.ok) { r.arrivalException = s.why; if (s.part) r.arrivalPart = s.part; n.exceptions++; continue; }
    r.arrivalProven = `stood there on build ${db.build}: ${[s.level, wayText(s.way)].filter(Boolean).join(', ')}`;
    n.proven++; if (s.way?.to === 'open ground') n.weaker++;
    if (!s.from) continue;
    if (r.arrival) r.arrivalFiled = r.arrival;
    r.arrival = s.pos; r.arrivalKind = s.kind; r.arrivalSource = s.from; n.better++;
    // An entrance that was a window or a wall is not the entrance.
    if (/^entrance/.test(s.kind)) { r.entrance = s.pos; r.entranceKind = 'proven'; r.entranceSource = s.from; delete r.streetSide; }
  }
  return n;
}

// Called by build.mjs --facts, after the points of the files are on the records.
export function applyArrivals(records, problems) {
  const build = surveyedBuilds().at(-1);
  if (!build) { problems.push('data/arrivals-<build>.json is missing: arrival points are what the files say, not proven in the game. tools/data/survey-arrivals.mjs makes it'); return null; }
  return { build, ...layArrivals(records, JSON.parse(fs.readFileSync(arrivalsFile(build), 'utf8'))) };
}
