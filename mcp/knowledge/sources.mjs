// The game's own definitions, laid over the records: handling and performance of every vehicle, the item catalog
// (prices, descriptions, classes), interiors, named areas, radio stations, weather types. They come from the
// installed game's archives as dumped by ragetools/vi-data (one JSON file per subject, build stamped) and are
// fetched once into raw/vi-data. Nothing here is typed in by hand: a new game build means new files, and the same
// code lays them over again.
import fs from 'node:fs';
import { headers } from './network.mjs';
import { norm } from './wiki.mjs';

const at = f => new URL(f, import.meta.url);
const BASE = 'https://raw.githubusercontent.com/ragetools/vi-data/main/';

export async function viData(name, problems) {
  const file = at(`raw/vi-data/${name}.json`);
  if (!fs.existsSync(file)) {
    try {
      fs.mkdirSync(at('raw/vi-data/'), { recursive: true });
      const r = await fetch(BASE + name + '.json', { headers, redirect: 'error', signal: AbortSignal.timeout(60000) });
      if (!r.ok) throw Error('HTTP ' + r.status);
      const text = await r.text();
      JSON.parse(text);
      fs.writeFileSync(file, text);
    } catch (e) {
      problems.push(`vi-data/${name}.json is not there and could not be fetched (${e.message}): its fields are missing.`);
      return null;
    }
  }
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { problems.push(`vi-data/${name}.json: ${e.message}`); return null; }
}

// Fetch every upstream file that is here once more. Returns [{ file, state: 'new' | 'same' | 'kept' }].
export async function refreshSources(problems) {
  const DUMPS = 'https://raw.githubusercontent.com/DurtyFree/gta-vi-data-dumps/main/';
  const list = dir => (fs.existsSync(at(dir)) ? fs.readdirSync(at(dir)).filter(f => f.endsWith('.json')) : []);
  const jobs = [...list('raw/').map(f => ['raw/' + f, DUMPS + f]), ...list('raw/vi-data/').map(f => ['raw/vi-data/' + f, BASE + f]),
    ...list('raw/vi-natives/').map(f => ['raw/vi-natives/' + f, 'https://raw.githubusercontent.com/ragetools/vi-natives/dist/' + f])];
  return await Promise.all(jobs.map(async ([file, url]) => {
    try {
      const r = await fetch(url, { headers, redirect: 'error', signal: AbortSignal.timeout(120000) });
      if (!r.ok) throw Error('HTTP ' + r.status);
      const text = await r.text(), was = fs.readFileSync(at(file), 'utf8');
      const size = j => (Array.isArray(j) ? j.length : Object.keys(j).length);
      if (size(JSON.parse(text)) < size(JSON.parse(was)) / 2) throw Error('it holds less than half of what the one here does');
      if (text === was) return { file, state: 'same' };
      fs.writeFileSync(at(file) + '.new', text);
      fs.renameSync(at(file) + '.new', at(file));
      return { file, state: 'new' };
    } catch (e) {
      problems.push(`${file} was not refreshed (${e.message}): the one from before is used.`);
      return { file, state: 'kept' };
    }
  }));
}

const num = (x, d = 2) => (typeof x === 'number' && Number.isFinite(x) ? Number(x.toFixed(d)) : undefined);
const put = (r, fields) => { for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== null && v !== '') r[k] = v; };
const id32 = s => '0x' + String(s).replace(/^0x/i, '').toUpperCase().padStart(8, '0');

// records: every record built so far (vehicles, peds, weapons, places, clothing, animations). Adds fields to them
// and pushes new kinds. Returns { build, counts } for the build report.
export async function applyGameData(records, problems) {
  const counts = {};
  let build = null;
  const byKind = k => records.filter(r => r.kind === k);
  const source = (r, s) => { if (!r.sources.includes(s)) r.sources.push(s); };

  // ---- vehicles: what the game itself computes for each model (its performance estimates), and its handling ----
  const V = await viData('vehicles', problems);
  if (V) {
    build = V.build;
    const byModel = new Map(V.vehicles.map(v => [String(v.name).toLowerCase(), v]));
    let n = 0;
    for (const r of byKind('vehicle')) {
      const v = byModel.get(String(r.model || r.id).toLowerCase());
      if (!v) continue;
      n++;
      const p = v.performance || {}, h = v.handling || {}, m = v.model || {};
      put(r, {
        make: v.make || undefined, description: v.description || undefined, price: v.price, sellPrice: v.sellPrice,
        topSpeedKmh: p.topSpeed > 0 ? Math.round(p.topSpeed * 3.6) : undefined,
        accel0to60s: p.accelZeroSixty > 0 ? num(p.accelZeroSixty, 2) : undefined,
        brakingM: p.brakingSixtyZero > 0 ? num(p.brakingSixtyZero, 1) : undefined,
        turnRadiusM: p.turnRadius > 0 ? num(p.turnRadius, 1) : undefined,
        massKg: h.fMass > 0 ? Math.round(h.fMass) : undefined,
        rating: p['ratingsRoad.fOverallRating'] > 0 ? Math.round(p['ratingsRoad.fOverallRating']) : undefined,
        ratingSpeed: p['ratingsRoad.fSpeedRating'] > 0 ? Math.round(p['ratingsRoad.fSpeedRating']) : undefined,
        ratingHandling: p['ratingsRoad.fHandlingRating'] > 0 ? Math.round(p['ratingsRoad.fHandlingRating']) : undefined,
        ratingAcceleration: p['ratingsRoad.fAccelerationRating'] > 0 ? Math.round(p['ratingsRoad.fAccelerationRating']) : undefined,
        ratingBrakes: p['ratingsRoad.fBrakesRating'] > 0 ? Math.round(p['ratingsRoad.fBrakesRating']) : undefined,
        offroadRating: p['ratingsOffroad.fOverallRating'] > 0 ? Math.round(p['ratingsOffroad.fOverallRating']) : undefined,
        strength: p.fStrengthRating > 0 ? num(p.fStrengthRating, 2) : undefined,
        takeOffSpeedKmh: p.takeOffSpeed > 0 ? Math.round(p.takeOffSpeed * 3.6) : undefined,
        electric: h.bElectric === true ? true : undefined,
        swankness: /SWANKNESS_(\d)/.test(m.swankness || '') ? Number(RegExp.$1) : undefined,
        gameName: v.displayName || undefined,
      });
      if (v.displayName && norm(v.displayName) !== norm(r.name)) r.aliases.push(v.displayName);
      if (v.make) { r.aliases.push(v.make + ' ' + (v.displayName || r.name)); r.tags.push(norm(v.make)); }
      if (h.bElectric === true) r.tags.push('electric', 'ev');
      source(r, 'vi-data/vehicles.json');
    }
    counts.vehiclesWithGameFigures = n;
  }

  // ---- the item catalog: what the game's shops call a thing, what it costs, what it is ----
  const I = await viData('items', problems);
  if (I) {
    const byId = new Map(I.items.map(x => [id32(x.id), x]));
    let w = 0, c = 0;
    for (const r of byKind('weapon')) {
      const it = byId.get(id32(r.id));
      if (!it) continue;
      w++;
      put(r, { description: it.description, price: it.price, manufacturer: it.manufacturer, caliber: it.caliber, class: it.weaponClass, subclass: it.weaponSubclass, fireMode: it.fireMode, subtype: it.subtype });
      for (const t of [it.weaponClass, it.weaponSubclass, it.subtype]) if (t) { r.tags.push(norm(t)); r.aliases.push(t); }
      source(r, 'vi-data/items.json');
    }
    for (const r of byKind('clothing')) {
      const it = byId.get(id32(r.id));
      if (!it) continue;
      c++;
      put(r, { price: it.price, colour: it.swatch, baseName: it.baseName });
    }
    counts.weaponsInCatalog = w;
    counts.clothingInCatalog = c;
  }

  // ---- the engine's weapon definitions (the stats a hit is computed from). They are keyed by the engine's weapon
  //      names, which the shop items above do not carry, so they are their own kind rather than a guessed join. ----
  const W = await viData('weapons', problems);
  if (W) {
    for (const x of W.weapons) {
      const s = x.stats || {};
      const between = s['WeaponTimeBetweenShots.TimeBetweenShotsMin'];
      const r = { kind: 'weapontype', id: String(x.name).toLowerCase(), name: x.name, category: x.group, tags: [x.group], aliases: [String(x.name).replace(/^(VEHICLE_)?WEAPON_/, '').replace(/_/g, ' ').toLowerCase()], sources: ['vi-data/weapons.json'] };
      put(r, {
        hash: x.hash, group: x.group, model: x.model || undefined,
        damage: num(s['DamageModes[0].Damage'], 1), rangeM: num(s['WeaponRanges.WeaponRange'], 0), effectiveRangeM: num(s['WeaponRanges.EffectiveRangeMax'], 0),
        clipSize: s['ClipInfos.Size'] > 0 ? s['ClipInfos.Size'] : undefined, reloadS: s['WeaponReload.ReloadTime'] > 0 ? num(s['WeaponReload.ReloadTime'], 2) : undefined,
        fireRateRpm: between > 0 ? Math.round(60 / between) : undefined, force: num(s['WeaponForce.Force'], 0), caliber: s.Caliber ? String(s.Caliber).replace(/^WEAPON_CALIBER_/, '').toLowerCase() : undefined,
      });
      records.push(r);
    }
    counts.weaponTypes = W.weapons.length;
  }

  // ---- places the game's map names: interiors with their position, areas with their outline ----
  const IN = await viData('interiors', problems);
  if (IN) {
    let n = 0;
    for (const x of IN.interiors) {
      if (!Array.isArray(x.pos)) continue;
      const size = Array.isArray(x.bb_min) && Array.isArray(x.bb_max) ? Math.round(Math.hypot(x.bb_max[0] - x.bb_min[0], x.bb_max[1] - x.bb_min[1])) : undefined;
      const r = { kind: 'interior', id: x.name, name: x.displayName || x.name, category: x.group, tags: ['interior', x.group], aliases: x.displayName ? [x.name] : [], sources: ['vi-data/interiors.json'] };
      put(r, { pos: x.pos.map(v => num(v, 1)), x: num(x.pos[0], 1), y: num(x.pos[1], 1), z: num(x.pos[2], 1), group: x.group, rooms: (x.rooms || []).filter(n2 => !/^hash_|^limbo$/.test(n2)), roomCount: x.roomCount, sizeM: size, named: !!x.displayName, entitySets: x.entitySets && x.entitySets.length ? x.entitySets : undefined });
      records.push(r);
      n++;
    }
    counts.interiors = n;
  }
  const L = await viData('locations', problems);
  if (L) {
    const places = byKind('place');
    const known = new Set(places.map(p => norm(p.name)));
    let areas = 0, added = 0;
    for (const x of L.locations) {
      const name = x.displayName || x.name;
      const c = x.center;
      if (x.kind === 'street') {
        records.push({ kind: 'area', id: x.name, name, category: 'street', areaKind: 'street', tags: ['street'], aliases: [], sources: ['vi-data/locations.json'] });
        continue;
      }
      if (x.kind === 'location') {
        if (!c || known.has(norm(name))) continue;  // one place per name
        known.add(norm(name));
        const r = { kind: 'place', id: 'G' + String(x.hash).replace(/^0x/, ''), name, category: 'Game map', tags: ['Game map', x.region, x.neighborhood].filter(Boolean), aliases: [], sources: ['vi-data/locations.json'] };
        put(r, { x: num(c.x, 1), y: num(c.y, 1), z: num(c.z ?? 0, 1), coords: [num(c.x, 1), num(c.y, 1), num(c.z ?? 0, 1)], region: x.region, district: x.neighborhood || x.region, county: x.county, interior: x.interiorCount > 0, interiorCount: x.interiorCount, flags: [] });
        records.push(r);
        added++;
        continue;
      }
      const b = x.bounds;
      const r = { kind: 'area', id: x.name, name, category: x.kind, areaKind: x.kind, tags: [x.kind, x.region, x.county].filter(Boolean), aliases: [], sources: ['vi-data/locations.json'] };
      put(r, { region: x.region, county: x.county, pos: c ? [num(c.x, 1), num(c.y, 1)] : undefined, x: c ? num(c.x, 1) : undefined, y: c ? num(c.y, 1) : undefined, bounds: b ? [num(b.minX, 0), num(b.minY, 0), num(b.maxX, 0), num(b.maxY, 0)] : undefined, sizeM: b ? Math.round(Math.hypot(b.maxX - b.minX, b.maxY - b.minY)) : undefined });
      records.push(r);
      areas++;
    }
    counts.areas = areas;
    counts.placesFromGameMap = added;
  }

  // ---- every object (prop) model of the game, with its size: what spawn.model() can place ----
  const OB = await viData('objects', problems);
  if (OB) {
    for (const x of OB.objects) {
      if (/_(slod|lod|batch)\d*$|_batch_slod$/.test(x.name)) continue;  // distance stand-ins, not things to place
      const a = x.archetype || {};
      const size = Array.isArray(a.bb_min) && Array.isArray(a.bb_max) ? [0, 1, 2].map(i => num(a.bb_max[i] - a.bb_min[i], 2)) : null;
      const r = { kind: 'object', id: x.name, name: x.name, category: x.group, tags: [x.group].filter(Boolean), aliases: [], sources: ['vi-data/objects.json'] };
      put(r, { model: x.name, group: x.group, widthM: size ? size[0] : undefined, lengthM: size ? size[1] : undefined, heightM: size ? size[2] : undefined, sizeM: size ? num(Math.max(...size), 2) : undefined, breakable: x.kind === 'fragment' ? true : undefined });
      records.push(r);
    }
    counts.objects = records.filter(r => r.kind === 'object').length;
  }

  // ---- radio and weather ----
  const R = await viData('radio', problems);
  if (R) {
    for (const x of R.stations) {
      if (!x.displayName) continue;
      const tracks = (x.tracks || []).filter(t => t.displayTitle).map(t => `${t.displayArtist || '?'}: ${t.displayTitle}`);
      const r = { kind: 'radio', id: x.name, name: x.displayName, category: x.onWheel ? 'on the radio wheel' : 'not on the wheel', tags: ['radio', 'station'], aliases: [x.name.replace(/^radio_/, '').replace(/_/g, ' ')], sources: ['vi-data/radio.json'] };
      put(r, { onWheel: !!x.onWheel, hidden: !!x.hidden, trackCount: x.trackCount, minutes: x.totalDurationMs ? Math.round(x.totalDurationMs / 60000) : undefined, tracks: [...new Set(tracks)].slice(0, 400), hash: x.hash });
      records.push(r);
    }
    counts.radioStations = records.filter(r => r.kind === 'radio').length;
  }
  const WE = await viData('weather', problems);
  if (WE) {
    for (const x of WE.weathers) {
      const r = { kind: 'weather', id: String(x.name).toLowerCase(), name: x.name, category: x.category, tags: ['weather', x.category, x.is_nice ? 'nice' : null, x.rain > 0.3 ? 'rain' : null, x.fog > 0.5 ? 'fog' : null, x.snow > 0 ? 'snow' : null, x.sandstorm ? 'sandstorm' : null].filter(Boolean), aliases: [x.short_name].filter(Boolean), sources: ['vi-data/weather.json'] };
      put(r, { rain: x.rain, fog: x.fog, snow: x.snow, sun: x.sun, wind: x.wind ? x.wind.max : undefined, nice: !!x.is_nice, cloudCover: x.cloud_cover, humidity: x.humidity });
      records.push(r);
    }
    counts.weatherTypes = WE.weathers.length;
  }
  for (const r of records) { r.tags = [...new Set((r.tags || []).filter(Boolean))]; r.aliases = [...new Set((r.aliases || []).filter(s => s && s !== r.name))]; }
  return { build, counts };
}

// Every native of this build with the best name anyone has for it, from ragetools/vi-natives (all 6,829 named, each
// with how sure the name is, the argument cell count read from the executable, and often named parameters). Written
// compact for the runtime, which lays it under ViceHook's own database (whose names and types win where it has them).
export async function buildNatives(problems) {
  const file = at('raw/vi-natives/natives.json');
  if (!fs.existsSync(file)) {
    try {
      fs.mkdirSync(at('raw/vi-natives/'), { recursive: true });
      const r = await fetch('https://raw.githubusercontent.com/ragetools/vi-natives/dist/natives.json', { headers, redirect: 'error', signal: AbortSignal.timeout(120000) });
      if (!r.ok) throw Error('HTTP ' + r.status);
      const text = await r.text();
      JSON.parse(text);
      fs.writeFileSync(file, text);
    } catch (e) { problems.push(`vi-natives could not be fetched (${e.message}): natives keep ViceHook's names only.`); return 0; }
  }
  const db = JSON.parse(fs.readFileSync(file, 'utf8'));
  const TYPE = { Entity: 'entity', Ped: 'entity', Vehicle: 'entity', Object: 'entity', Pickup: 'entity', Vector3: 'vector3', float: 'float', BOOL: 'bool', int: 'int', Hash: 'uint', 'unsigned int': 'uint', 'const char*': 'string' };
  const out = {};
  let n = 0;
  for (const [ns, list] of Object.entries(db)) {
    for (const [id, x] of Object.entries(list)) {
      const params = (x.params || []).map(p => ({ t: TYPE[p.type] || 'any', n: /^p\d+$/.test(p.name) ? undefined : p.name, was: p.type }));
      const res = x.research || {};
      const e = { n: x.name, ns, c: x.confidence, p: params.map(p => p.t), ac: res.arg_cells, rc: res.return_cells, r: TYPE[x.return_type] || (x.return_type === 'void' ? null : 'any') };
      if (params.some(p => p.n)) e.pn = params.map(p => p.n || '');
      // Its other names: the game's decompiled scripts and older lists use them.
      const also = (x.aliases || []).filter(a => a && a !== x.name);
      if (also.length) e.a = also;
      if (x.description) e.d = x.description.split('\n')[0].slice(0, 300);
      else if (res.evidence && !/^hash identity/.test(res.evidence)) e.ev = res.evidence.slice(0, 200);
      out[id.toUpperCase().replace('0X', '0x')] = e;
      n++;
    }
  }
  fs.writeFileSync(at('data/natives.json'), JSON.stringify({ from: 'ragetools/vi-natives (dist/natives.json)', natives: out }));
  return n;
}
