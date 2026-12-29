// What goes on in the venues of the map, from the game's own files: the spots laid out in each one and what each is for,
// the hours and conditions the files put on them, and the people who work or live there with their daily schedule.
//
//   scenarioregions.rpf         437,000 spots: activity, place, heading, who may use it, hours, which part of the map must be loaded
//   persistentcharacters.zmt    3,689 people the game keeps: which looks they have, which schedule they follow
//   pedschedules.rpf            the schedules: from this hour, at this place, one of these activities, in this role
//   pedschedulesets.zmt         schedules handed to whoever fits (a janitor for each petrol station)
//   ambientpedmodelsets.zmt     which models a kind of person can have
//   scenario/info, conditionalanims, propsets   the anim scene each activity plays and what it puts in a hand
//
// tools/data/extract-venues.mjs converts these files and calls buildVenues, which writes data/venues.json. The member names in
// the files are hashes, and not joaat of the names one would expect. A few schedule files are kept as text with readable names
// ("CPedSchedulePack": Volumes, Tasks, TimeOfDaySchedules, StartTime, ScenarioName, PedRole); the others hold the same members
// in the same order, which is how those were told apart. The members of the spots go by their values: hours run 0 to 24,
// model sets are found in the file of model sets, activities in the list of scenarios. Where people were seen in the game
// (data/venues-seen-<build>.json) that is said beside it. A member that is not understood is not passed on.
import fs from 'node:fs';
import path from 'node:path';
import { joaat } from '../natives.mjs';
import { rotate } from './assets.mjs';
import { dataFor } from './build_data.mjs';

const DATA = new URL('./data/venues.json', import.meta.url), RAW = new URL('./raw/', import.meta.url);
const r2 = v => Math.round(v * 100) / 100;
export const hex = n => '0x' + (Number(n) >>> 0).toString(16).toUpperCase().padStart(8, '0');
const num = s => (/^0x[0-9a-f]{1,8}$/i.test(s) ? parseInt(s, 16) : joaat(s)) >>> 0;
const read = f => JSON.parse(fs.readFileSync(new URL(f, RAW), 'utf8'));

// An interior's kind is in its file name: jt_bar_1_gfa is a bar.
const KIND = { bar: 'bar', clb: 'nightclub', stp: 'strip club', del: 'diner or cafe', ffd: 'fast food', cnv: 'convenience store', lqr: 'liquor store', gas: 'gas station',
  clt: 'clothes shop', acc: 'clothes shop', sho: 'shoe shop', jwl: 'jeweller', elc: 'electronics shop', str: 'shop', pwn: 'pawn shop', gun: 'gun shop', brm: 'gun shop', tat: 'tattoo parlour', har: 'hair salon', psy: 'psychic',
  gym: 'gym', mod: 'garage', csr: 'car dealer', bnk: 'bank', pay: 'loan shop', hsp: 'hospital', pol: 'police station', fir: 'fire station', prn: 'prison', mal: 'mall', ter: 'station or terminal',
  hot: 'hotel', mot: 'motel', bwl: 'bowling alley', law: 'office', off: 'office', lau: 'laundry', arp: 'pharmacy', yht: 'yacht' };
// A place outdoors goes by its name on the map.
const OUTDOOR = [[/mall\b|market|shopping/i, 'market'], [/\bbeach\b|playa/i, 'beach'], [/marina\b|harbou?r|boat ?(?:yard|house|works)|\bdocks?\b|wharf/i, 'marina'], [/church|chapel|cathedral|temple|synagogue|mosque|iglesia/i, 'church'], [/\bpier\b/i, 'pier'],
  [/police|sheriff/i, 'police station'], [/hospital|medical/i, 'hospital'], [/fire station/i, 'fire station'], [/golf|country club/i, 'golf course'], [/skate|basketball|tennis/i, 'sports ground'],
  [/stadium|arena|raceway|speedway|dragway/i, 'stadium'], [/zoo|theme park|water ?park|funfair/i, 'attraction'], [/\bpark\b|garden/i, 'park'], [/plaza/i, 'plaza'], [/cemetery|graveyard/i, 'cemetery'],
  [/motel/i, 'motel'], [/hotel|resort/i, 'hotel'], [/\bbar\b|tavern|saloon|pub\b|brew/i, 'bar'], [/diner|caf[eé]|grill|burger|pizza|restaurant|kitchen|crab|shack/i, 'diner or cafe'], [/trailer ?park|camp/i, 'camp']];
// Homes and offices that only carry such a word in their name.
const NOT_A_VENUE = /\bapts\b|condos|residen|liquor|office|garage|coal|building|storage/i;
const REACH = { beach: 90, park: 70, plaza: 45, marina: 70, pier: 70, stadium: 90, attraction: 90, 'golf course': 90, camp: 60 };

// Spots for people. Animals, collectibles, seats in vehicles and the player's own spots are not a venue's routine.
const NOT_PEOPLE = /^(?:animals_|levdes|vehicle|player$|code$|lookat$|itemuse$|layout$|weapon$|kit_ped_prop)/;

const block = (t, type) => t.split(new RegExp(`<Item type="${type}">`)).slice(1);
const RX = new Map(), get = (t, tag) => ((RX.get(tag) || RX.set(tag, new RegExp(`<${tag}(?: [^>]*)?>([^<]*)</${tag}>`)).get(tag)).exec(t) || [])[1];  // some values carry hex="1"
const clock = h => { const s = Buffer.from(h || '', 'hex').toString('latin1').replace(/\0[\s\S]*$/, ''); const m = /^(\d+):(\d+)/.exec(s); return m ? Number(m[1]) + Number(m[2]) / 60 : null; };
const F = { points: '_0x12B53255', name: '_0xACEC22BE', type: '_0x0B675857', who: '_0x5A7D0063', at: '_0xEF33AEF9', flags: '_0x4B621302', window: '_0x86518D50', from: '_0x14FA2FC1', to: '_0xEC0AE4B1', load: '_0xD5B89AA8', loadName: '_0x53C9CFA2', story: '_0xB6BB6516', chance: '_0x18514390' };

function* files(dir) { for (const e of fs.readdirSync(dir, { recursive: true, withFileTypes: true })) if (e.isFile() && e.name.endsWith('.xml')) yield path.join(e.parentPath ?? e.path, e.name); }

// Which crowd or event a file of spots is for: "" for the everyday ones.
export function variantOf(file) {
  const b = file.toLowerCase().replace(/\.zmt.*$/, '');
  if (/^spr_(?:[a-z0-9]+_){1,2}\d+[a-z]?$/.test(b) || /^[0-9a-f]{16}$/.test(b) || /^spr_(?:sea|nb_tpk)|^spr_lo_lr4_01_1$/.test(b)) return '';
  return b.replace(/^spr_/, '').replace(/^(?:[a-z]{2}\d*_)?\d+[a-z]?_/, '').replace(/_/g, ' ');
}

export function buildVenues(cache, log = () => {}) {
  const S = read('vi-data/scenarios.json'), I = read('vi-data/interiors.json').interiors, L = read('vi-data/locations.json').locations, P = read('game/placements.json').placements;
  const act = new Map(S.scenarios.map(s => [num(s.hash), { name: s.name_resolved ? s.name : null, group: s.group }]));
  for (const g of S.scenario_type_groups) act.set(num(g.hash), { name: 'one of ' + g.types.map(t => t.scenario).join(', '), group: 'group', of: g.types.map(t => t.hash) });
  const model = new Map([...Object.values(read('game/names.json').names), ...read('vi-data/peds.json').kits.map(k => k.name)].filter(Boolean).map(n => [joaat(n) >>> 0, n]));

  // --- what each activity is made of: the anim scene it plays (by sex, by its readable name) and the things it puts in a hand
  const f64 = path.join(cache, 'props64.json'), names64 = fs.existsSync(f64) ? JSON.parse(fs.readFileSync(f64, 'utf8')) : {};  // props by the 64-bit hash of their name, the last eight bytes first
  const propSets = new Map(block(fs.readFileSync(path.join(cache, 'ai/propsets.zmt.xml'), 'utf8'), '_0xD45DC00C').map(b => [num(get(b, F.name)), [get(b, F.name), ...[...b.matchAll(/<_0xCAD4FAD7>([^<]*)</g)].map(m => m[1])].map(x => /^0x/.test(x) ? model.get(num(x)) : x).concat([...b.matchAll(/<_0xACEC22BE hex="1">([0-9a-f]{16})</g)].map(m => names64[Buffer.from(m[1], 'hex').reverse().toString('hex').toUpperCase()])).filter(Boolean)]));
  const held = new Map(), made = new Map(), xml = d => fs.existsSync(path.join(cache, d)) ? [...files(path.join(cache, d))] : [];
  for (const f of xml('ca')) for (const b of block(fs.readFileSync(f, 'utf8'), '_0x81BAD288')) {
    const props = block(b, '_0x487D57C3').flatMap(q => [get(q, '_0xE30A73B2'), get(q, '_0x91B590B0')]).filter(x => x && x !== '0x00000000').flatMap(x => propSets.get(num(x)) || [model.get(num(x)) || (/^0x/.test(x) ? null : x)]).filter(Boolean);
    if (props.length) held.set(num(get(b, F.name)), [...new Set(props)]);
  }
  for (const f of xml('info')) for (const b of fs.readFileSync(f, 'utf8').split(/\n    <Item type="[^"]+">/).slice(1)) {  // the items of the file's own list, not those within them
    const id = num(get(b, F.name) || '0');
    if (!act.has(id) || !b.includes('_0x61E6069A')) continue;
    const scenes = [...new Set([...b.matchAll(/<_0xA2AA55B1>([^<]*)</g)].map(m => m[1]).filter(x => x !== '0x00000000'))], group = /<_0x61E6069A n="\d+">([\s\S]*?)<\/_0x61E6069A>/.exec(b);
    const props = [...new Set([...(group?.[1].matchAll(/<Item>([^<]*)</g) || [])].flatMap(m => held.get(num(m[1])) || []))];
    if (scenes.length || props.length) made.set(id, { ...(scenes.length ? { scenes } : {}), ...(props.length ? { props: props.slice(0, 12) } : {}) });
  }
  const working = new Map(S.scenarios.filter(s => s.activity_type).map(s => [num(s.hash), s.activity_type]));
  const more = h => ({ ...(working.has(h) ? { is: working.get(h) } : {}), ...(made.get(h) || {}) });
  log(`${made.size} activities with their scene or props, ${[...made.values()].filter(m => m.props).length} with props`);

  const T = read('game/types.json').interiors, roomName = read('game/room-names.json').names, h32 = x => /^0x[0-9a-f]{8}$/i.test(x) ? hex(parseInt(x, 16)) : hex(joaat(x));

  // --- the venues: interiors with a name on the map, one per building, then the places outdoors
  const venues = [], inner = [];
  for (const i of I) {
    const code = (/_([a-z]{3})_\d/.exec(i.name) || [])[1], kind = KIND[code];
    if (!i.displayName || !kind || !i.bb_min) continue;
    for (const p of P[i.hash] || [{ pos: i.pos, rot: [0, 0, 0, 1] }]) {
      if (!p.pos) continue;
      let v = venues.find(v => v.name === i.displayName && Math.hypot(v.pos[0] - p.pos[0], v.pos[1] - p.pos[1]) < 80);
      if (!v) venues.push(v = { name: i.displayName, kind, pos: p.pos.map(r2), interiors: [], reach: 14 });
      v.interiors.push(i.name);
      inner.push({ v, pos: p.pos, inv: p.rot?.length === 4 ? [-p.rot[0], -p.rot[1], -p.rot[2], p.rot[3]] : [0, 0, 0, 1], min: i.bb_min, max: i.bb_max,
        // The rooms, smallest first; the first one of the file is the outside.
        rooms: (T[i.hash]?.rooms || []).slice(1).filter(q => q.box).map(q => ({ box: q.box, name: roomName[h32(q.name)]?.[0] ?? (/^[\w ]+$/.test(q.name) ? q.name : hex(joaat(q.name))), size: q.box[1].reduce((a, v, k) => a * Math.max(0.1, v - q.box[0][k]), 1) })).sort((a, b) => a.size - b.size) });
    }
  }
  for (const x of L) {
    const at = x.pos || x.center, kind = x.displayName && (x.kind === 'location' || (x.kind === 'region' && /beach/i.test(x.displayName))) && !NOT_A_VENUE.test(x.displayName) && (OUTDOOR.find(([re]) => re.test(x.displayName)) || [])[1];
    if (!at || !kind) continue;
    const pos = Array.isArray(at) ? at : [at.x, at.y, at.z ?? null];
    if (venues.some(v => v.interiors.length && v.name === x.displayName && Math.hypot(v.pos[0] - pos[0], v.pos[1] - pos[1]) < 150)) continue;
    venues.push({ name: x.displayName, kind, pos: pos.map(v => v === null ? null : r2(v)), interiors: [], reach: REACH[kind] || 35, area: x.region });
  }
  const CELL = 100, cells = new Map(), key = (x, y) => Math.floor(x / CELL) + ',' + Math.floor(y / CELL);
  const put = (x, y, r, what) => { for (let a = Math.floor((x - r) / CELL); a <= Math.floor((x + r) / CELL); a++) for (let b = Math.floor((y - r) / CELL); b <= Math.floor((y + r) / CELL); b++) { const k = a + ',' + b; (cells.get(k) || cells.set(k, []).get(k)).push(what); } };
  for (const i of inner) put(i.pos[0], i.pos[1], Math.hypot(...i.min, ...i.max) + 14, { in: i });
  for (const v of venues) if (!v.interiors.length) put(v.pos[0], v.pos[1], v.reach, { out: v });
  // The venue a point belongs to: the interior it lies in, else the nearest venue whose reach it is in.
  const venueAt = p => {
    let best = null, bd = Infinity;
    for (const c of cells.get(key(p[0], p[1])) || []) {
      if (c.in) {
        const l = rotate(c.in.inv, [p[0] - c.in.pos[0], p[1] - c.in.pos[1], p[2] - c.in.pos[2]]);
        const d = Math.hypot(...l.map((v, k) => Math.max(c.in.min[k] - v, 0, v - c.in.max[k])));
        if (d <= 0.25) return { v: c.in.v, inside: true, room: c.in.rooms.find(q => l.every((v, k) => v >= q.box[0][k] - 0.3 && v <= q.box[1][k] + 0.3))?.name };
        if (d < 14 && d < bd) { bd = d; best = c.in.v; }
      } else { const d = Math.hypot(p[0] - c.out.pos[0], p[1] - c.out.pos[1]); if (d < c.out.reach && 14 + d < bd) { bd = 14 + d; best = c.out; } }
    }
    return best && { v: best, inside: false };
  };

  // --- who a kind of person can be
  const sets = new Map();
  for (const b of block(fs.readFileSync(path.join(cache, 'ai/ambientpedmodelsets.zmt.xml'), 'utf8'), '_0x84BD36A0'))
    sets.set(num(get(b, F.name)), [...b.matchAll(/<_0xCAD4FAD7>([^<]*)</g)].map(m => num(m[1])));
  const usedSets = new Set();

  // --- the spots
  const activities = [], aIx = new Map(), loads = [], lIx = new Map();
  const ix = (list, map, k, make) => { if (!map.has(k)) { map.set(k, list.length); list.push(make()); } return map.get(k); };
  let points = 0, kept = 0;
  for (const f of files(path.join(cache, 'regions'))) {
    const t = fs.readFileSync(f, 'utf8'), variant = variantOf(path.basename(f));
    for (const b of t.slice(0, t.indexOf('<_0x672A446B') > 0 ? t.indexOf('<_0x672A446B') : undefined).split(`<Item type="${F.points}">`).slice(1)) {
      points++;
      const type = num(get(b, F.type) || '0'), a = act.get(type);
      if (!a || NOT_PEOPLE.test(a.group) || /^animal/i.test(a.name || '')) continue;
      const at = get(b, F.at).split(',').map(Number), here = venueAt(at);
      if (!here) continue;
      kept++;
      const who = num(get(b, F.who) || '0'), hours = block(b, F.window).map(w => [Number(get(w, F.from)), Number(get(w, F.to))]).filter(w => w.every(Number.isFinite)), load = block(b, F.load)[0];
      if (who) usedSets.add(who);
      const need = load && { map: num(get(load, F.loadName) || '0'), story: num(get(load, F.story) || '0') };
      (here.v.spots ||= []).push([ix(activities, aIx, type, () => ({ hash: hex(type), name: a.name, group: a.group, ...more(type), ...(a.of ? { of: a.of } : {}) })), r2(at[0]), r2(at[1]), r2(at[2]), Math.round((at[3] * 180 / Math.PI + 360) % 360), here.inside ? 1 : 0, who ? hex(who) : 0,
        hours.length ? hours : 0, variant || 0, need && (need.map || need.story) ? ix(loads, lIx, need.map + ':' + need.story, () => ({ ...(need.map ? { map: hex(need.map) } : {}), ...(need.story ? { story: hex(need.story) } : {}) })) : -1, get(b, F.flags).slice(0, 16), here.room ?? 0]);
    }
  }
  log(`${points} spots, ${kept} of them at ${venues.filter(v => v.spots).length} venues`);

  // --- the people: schedules first, then who follows them
  const plans = new Map();
  for (const f of files(path.join(cache, 'schedules'))) {
    const t = fs.readFileSync(f, 'utf8'), pack = path.basename(f).replace(/^psp_|\.zmt.*$/g, '');
    if (t.includes('<rbf')) {
      for (const b of block(t, 'CPedScheduleInfo')) {
        const [vol, rest] = [b.split('<Tasks>')[0], b.slice(b.indexOf('<Tasks>'))], name = get(b, 'Name');
        const at = [...vol.matchAll(/<Position x="float:([^"]+)" y="float:([^"]+)" z="float:([^"]+)"/g)].map(m => m.slice(1, 4).map(Number));
        plans.set(num(name), { name, pack, places: new Map([[0, at]]), tasks: new Map([[0, [...rest.matchAll(/<PedRole>([^<]*)<[\s\S]*?<ScenarioName>([^<]*)</g)].map(m => ({ role: m[1], act: num(m[2]) }))]]), starts: [...rest.matchAll(/<StartTime>(\d+):(\d+)</g)].map(m => ({ h: Number(m[1]) + Number(m[2]) / 60, tasks: 0 })) });
      }
      continue;
    }
    for (const b of block(t, '_0x6A0B0832')) {
      const places = new Map(), tasks = new Map(), cut = b.indexOf('<_0xD17401D0'), end = b.indexOf('<_0x1848847B');
      for (const v of block(b.slice(0, cut), '_0x44B0D705')) places.set(num(get(v, F.name)), block(v, '_0xF253BB65').map(q => get(q, '_0x0C928991').split(',').slice(0, 3).map(Number)));
      for (const k of block(b.slice(cut, end), '_0xD7B48BD9')) tasks.set(num(get(k, F.name)), [...block(k, '_0xBBDF9424').map(q => ({ role: Number(get(q, '_0x224E2A1D')), act: num(get(q, '_0x044A8478') || '0') }))].map(q => ({ ...q, place: num(get(k, '_0x94605F04')) })));
      const name = get(b, F.name);
      plans.set(num(name), { name: /^0x/.test(name) ? null : name, pack, places, tasks, starts: block(b.slice(end), '_0xA0EB7031').map(q => ({ h: clock(get(q, '_0x90BDCFAD')), tasks: num(get(q, '_0x8F8D450D') || '0') })) });
    }
  }
  const cast = (id, who, planHash, how) => {
    const p = plans.get(planHash);
    if (!p) return 0;
    const by = new Map(), starts = p.starts.filter(s => s.h !== null).sort((a, b) => a.h - b.h);
    starts.forEach((s, i) => {
      const to = starts.length === 1 ? 24 : starts[(i + 1) % starts.length].h || 24, list = p.tasks.get(s.tasks) || [];
      const seen = new Set();
      for (const at of (list[0]?.place !== undefined ? p.places.get(list[0].place) : p.places.get(0)) || []) {
        const here = venueAt(at);
        if (!here || seen.has(here.v)) continue;
        seen.add(here.v);
        (by.get(here.v) || by.set(here.v, []).get(here.v)).push({ from: r2(starts.length === 1 ? 0 : s.h), to: r2(to), at: at.map(r2), ...(here.inside ? { inside: true } : {}), ...(here.room ? { room: here.room } : {}), role: list[0]?.role ?? null, does: [...new Set(list.map(q => q.act).filter(Boolean))].map(a => ix(activities, aIx, a, () => ({ hash: hex(a), name: act.get(a)?.name ?? null, group: act.get(a)?.group ?? null, ...more(a), ...(act.get(a)?.of ? { of: act.get(a).of } : {}) }))) });
      }
    });
    for (const [v, day] of by) { if (who) usedSets.add(who); (v.cast ||= []).push({ id: hex(id), how, who: who ? hex(who) : 0, plan: hex(planHash), pack: p.pack, ...(p.name ? { name: p.name } : {}), day }); }
    return by.size;
  };
  let people = 0;
  const taken = new Set();
  for (const b of block(fs.readFileSync(path.join(cache, 'ai/persistentcharacters.zmt.xml'), 'utf8'), '_0x691F01D2')) {
    const plan = num(get(b, '_0x2236C815') || '0');
    if (!plan) continue;
    taken.add(plan);
    people += cast(num(get(b, F.name)), num(get(b, '_0x456205F8') || '0'), plan, 'kept') ? 1 : 0;
  }
  for (const b of block(fs.readFileSync(path.join(cache, 'ai/pedschedulesets.zmt.xml'), 'utf8'), '_0xEAC19E3E')) {
    const who = num(get(b, '_0x05A36EDA') || '0');
    for (const m of b.matchAll(/<_0x5BB7ED9D>([^<]*)</g)) { const plan = num(m[1]); if (taken.has(plan)) continue; taken.add(plan); people += cast(num(get(b, F.name)), who, plan, 'handed out') ? 1 : 0; }
  }
  log(`${plans.size} schedules, ${people} people at ${venues.filter(v => v.cast).length} venues`);

  // --- the scenes: scripts that name places in a venue and make anim scenes. The scripts every other one builds on are left
  // out: a place and a scene in the same 50 MB file say nothing about each other.
  const dir = new URL('./data/scripts-1794606036/', import.meta.url);
  let scenes = 0;
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.cs')) : []) {
    if (/^(?:shared|gamemodes|storyhubs|native|scriptbase|headerdata|regions|switchscenes)\b|sex|dancer|naked/i.test(f) || fs.statSync(new URL(f, dir)).size > 6e6) continue;
    const t = fs.readFileSync(new URL(f, dir), 'utf8'), made = [...new Set([...t.matchAll(/CREATE_ANIM_SCENE\((0x[0-9A-F]{8}|Hash\("[^"]+"\))/g)].map(m => hex(m[1].startsWith('0x') ? parseInt(m[1], 16) : joaat(m[1].slice(6, -2)))))];
    if (!made.length) continue;
    const at = new Map();
    for (const m of t.matchAll(/new Vector3\((-?[\d.]+)f, (-?[\d.]+)f, (-?[\d.]+)f\)/g)) { const p = m.slice(1).map(Number), here = Math.hypot(p[0], p[1]) > 20 && venueAt(p); if (here) at.set(here.v, (at.get(here.v) || 0) + 1); }
    // The venue the script is about is the one most of its places are in; a script about the whole map has none.
    const top = [...at].sort((x, y) => y[1] - x[1])[0], all = [...at.values()].reduce((x, y) => x + y, 0);
    if (!top || top[1] < 2 || top[1] < all * 0.6) continue;
    (top[0].scripts ||= []).push({ script: f.slice(0, -3), places: top[1], scenes: made });
    scenes += made.length;
  }
  log(`${scenes} anim scenes in ${venues.reduce((x, v) => x + (v.scripts?.length || 0), 0)} scripts at ${venues.filter(v => v.scripts).length} venues`);

  const list = venues.filter(v => v.spots || v.cast || v.scripts), n = new Map();
  for (const v of list) { n.set(v.name, (n.get(v.name) || 0) + 1); if (v.pos[2] === null) v.pos[2] = v.spots?.[0]?.[3] ?? v.cast?.[0]?.day[0]?.at[2] ?? 0; }
  const who = Object.fromEntries([...usedSets].filter(s => sets.has(s)).map(s => [hex(s), sets.get(s).map(m => model.get(m) ?? hex(m))]));
  const out = { v: 1, from: 'scenarioregions, persistentcharacters, pedschedules, pedschedulesets, ambientpedmodelsets', activities, loads, who, venues: list };
  fs.writeFileSync(DATA, JSON.stringify(out));
  return { venues: list.length, spots: kept, people, scenes, kinds: Object.fromEntries(Object.entries(Object.groupBy(list, v => v.kind)).map(([k, v]) => [k, v.length]).sort((a, b) => b[1] - a[1])) };
}

// ---- reading it ----
let loaded = null;
export function venueMap() {
  const t = fs.existsSync(DATA) ? fs.statSync(DATA).mtimeMs : 0;
  if (loaded?.t === t) return loaded.map;
  const map = t ? JSON.parse(fs.readFileSync(DATA, 'utf8')) : null;
  loaded = { t, map };
  return map;
}
// What a survey of the running game found: per venue its visits, and per person how often they were there when their
// schedule said so. No survey on this machine, nothing said.
let seenAt = null, seenData = null;
export const venueKey = v => `${v.name}@${Math.round(v.pos[0])},${Math.round(v.pos[1])}`;
export function seenOf(v) {
  const { file } = dataFor('venues-seen'), t = fs.existsSync(file) ? file + fs.statSync(file).mtimeMs : 0;
  if (t !== seenAt) { seenAt = t; seenData = t ? JSON.parse(fs.readFileSync(file, 'utf8')).venues : {}; }
  return seenData[venueKey(v)] || null;
}
const norm = s => String(s).toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, ' ').trim();
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// The venues a name, a kind or a place means, nearest to `near` first.
export function findVenues({ name, kind, near, radius, limit = 20 } = {}) {
  let list = venueMap()?.venues || [];
  if (kind) { const k = norm(kind).replace(/s$/, ''); list = list.filter(v => norm(v.kind).includes(k)); }
  if (name) { const n = norm(name), exact = list.filter(v => norm(v.name) === n); list = exact.length ? exact : list.filter(v => (' ' + norm(v.name) + ' ').includes(' ' + n + ' ')); }
  if (near) list = list.map(v => [v, dist(v.pos, near)]).filter(([, d]) => !radius || d <= radius).sort((a, b) => a[1] - b[1]).map(([v]) => v);
  return list.slice(0, limit);
}

// Hours as the files give them: [18, 5] runs over midnight, and no hours means always.
export const openAt = (hours, h) => !hours || !hours.length || hours.some(([a, b]) => a === b || (a < b ? h >= a && h < b : h >= a || h < b));

const spotOf = (M, s) => ({ doing: M.activities[s[0]].name ?? M.activities[s[0]].hash, type: M.activities[s[0]].hash, ...(M.activities[s[0]].of ? { of: M.activities[s[0]].of } : {}), pos: [s[1], s[2], s[3]], headingDeg: s[4], inside: !!s[5], ...(s[11] ? { room: s[11] } : {}),
  ...(s[6] ? { who: M.who[s[6]] || [s[6]] } : {}), ...(s[7] ? { hours: s[7] } : {}), ...(s[8] ? { crowd: s[8] } : {}), ...(s[9] >= 0 ? { needs: M.loads[s[9]] } : {}) });
// One activity: its anim scenes by name and hash, its props, what kind of thing it is (Working, Drinking).
export function activityOf(name) {
  const a = venueMap()?.activities.find(a => a.name === name || a.hash === name);
  return a && { doing: a.name ?? a.hash, hash: a.hash, ...(a.is ? { is: a.is } : {}), scenes: (a.scenes || []).map(n => ({ name: n, hash: /^0x/.test(n) ? n : hex(joaat(n)) })), props: a.props || [] };
}
export function spotsOf(v, { hour, doing, inside, crowd } = {}) {
  const M = venueMap(), w = doing && String(doing).toLowerCase();
  return (v.spots || []).map(s => spotOf(M, s)).filter(s => (hour === undefined || openAt(s.hours, hour)) && (!w || s.doing.toLowerCase().includes(w)) && (inside === undefined || s.inside === inside) && (crowd === undefined || (s.crowd || '') === crowd));
}
// The people of a venue: who, what they do there and from when to when. With an hour, only those the schedule has there then.
export function castOf(v, { hour } = {}) {
  const M = venueMap(), out = [], seen = seenOf(v)?.people || {};
  for (const c of v.cast || []) {
    const day = c.day.map(d => ({ from: d.from, to: d.to, at: d.at, inside: !!d.inside, ...(d.room ? { room: d.room } : {}), does: d.does.map(i => M.activities[i].name ?? M.activities[i].hash), types: d.does.flatMap(i => M.activities[i].of || [M.activities[i].hash]) }));
    const now = hour === undefined ? day : day.filter(d => openAt([[d.from, d.to]], hour));
    if (now.length) out.push({ id: c.id, kept: c.how === 'kept', who: c.who ? M.who[c.who] || [c.who] : [], pack: c.pack, ...(c.name ? { name: c.name } : {}), ...(seen[c.id] ? { seen: seen[c.id] } : {}), day: now });
  }
  return out;
}

// What the game has going on at a venue against what the map says for that hour.
//   people: [{ id?, doing, type, at }]  id: which of the venue's own people it is, by the game's own record
// A person counts as: "cast" one of the venue's own people, doing what their schedule says; "off script" one of them doing
// something else; "spot" on a spot of the map, for what that spot is for, at an hour it is open; "closed" the same at an
// hour it is not; "furniture" sitting, leaning or using a thing (those spots hang on the furniture's model and are not
// in the map); "next door" one that the map has at a neighbouring venue; "extra" anything else that is an activity. Who only walks past is not counted.
export function compareVenue(v, hour, people) {
  const spots = spotsOf(v), cast = castOf(v, { hour }), found = [], used = new Set();
  const near = (a, b, r) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= r && Math.abs(a[2] - b[2]) <= 2.2;
  // Shops stand wall to wall, and a radius takes in the neighbour's counter: the same activity in another venue's map, at
  // that place, whether as a spot or as somebody's post.
  const others = findVenues({ near: v.pos, radius: 250, limit: 40 }).filter(o => o !== v).map(o => ({ spots: spotsOf(o), days: castOf(o).flatMap(c => c.day) }));
  const nextDoor = p => others.some(o => o.spots.some(s => near(s.pos, p.at, 1.6) && (s.type === p.type || s.of?.includes(p.type))) || o.days.some(d => near(d.at, p.at, 2.5) && d.types.includes(p.type)));
  for (const p of people) {
    const mine = p.id && castOf(v).find(c => c.id === p.id);
    if (mine) {
      const now = cast.find(c => c.id === p.id);
      found.push({ ...p, as: now && (!p.type || now.day.some(d => d.types.includes(p.type))) ? 'cast' : 'off script' });
      continue;
    }
    if (!p.type) continue;
    const at = spots.map((s, i) => [s, i]).filter(([s, i]) => !used.has(i) && near(s.pos, p.at, 1.6) && (s.type === p.type || s.of?.includes(p.type))).sort((a, b) => openAt(b[0].hours, hour) - openAt(a[0].hours, hour))[0];
    if (at) { used.add(at[1]); found.push({ ...p, as: openAt(at[0].hours, hour) ? 'spot' : 'closed', ...(at[0].hours ? { hours: at[0].hours } : {}) }); }
    else if (nextDoor(p)) found.push({ ...p, as: 'next door' });
    else found.push({ ...p, as: /^(?:sit|lean|prop_|lying|stand_counter)/i.test(p.doing || '') ? 'furniture' : 'extra' });
  }
  const n = k => found.filter(f => f.as === k).length, there = new Set(people.map(p => p.id).filter(Boolean));
  const missing = cast.filter(c => c.kept && !there.has(c.id)).map(c => ({ id: c.id, does: c.day[0].does, at: c.day[0].at }));
  return { matched: n('cast') + n('spot'), cast: n('cast'), spot: n('spot'), timed: found.filter(f => f.as === 'spot' && f.hours).length, closed: n('closed'), offScript: n('off script'), furniture: n('furniture'), nextDoor: n('next door'), extra: n('extra'), missing: missing.length, expected: cast.filter(c => c.kept).length, openSpots: spots.filter(s => openAt(s.hours, hour)).length, shutSpots: spots.filter(s => !openAt(s.hours, hour)).length, found, absent: missing };
}
