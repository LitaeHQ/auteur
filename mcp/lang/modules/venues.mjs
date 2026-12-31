// The venues of the map and what goes on in them: who works there, when, on which spots, and which scenes the game's scripts
// play there (mcp/knowledge/venues.mjs, from the game's own files), beside what the running game has there right now. It
// also starts a venue's own activity with people of yours, and fills the place as the game would at an hour.
import { seenOf, findVenues, activityOf, spotsOf, castOf, compareVenue, venueMap } from '../../knowledge/venues.mjs';
import { oneOrAll, noLostOptions } from '../given.mjs';

export const api = [
  { name: 'world.venue', sig: 'await world.venue(which = me, { hour } = {})', returns: 'Venue: { name, kind, pos, hour, activities: { "stand_clean_counter": { spots, hours: ["7-19"], rooms, is: "Working", scenes: [anim scene name], props } }, people: [{ id, who, does, hours: ["7-19"], room?, seen?, now }], crowds: [name], scenes: [{ script, scenes }], seen?: { visits, note? } } with the calls spots(), cast(), live(), check(), start(), fill(), goto(), clear()',
    tags: ['venue', 'what happens at', 'what goes on in the bar', 'who works here', 'staff', 'routine', 'schedule', 'opening hours', 'bartender', 'bouncer', 'club', 'gym', 'police station', 'hospital', 'shop', 'diner', 'casts', 'scenes of a place', 'busy hours'],
    summary: 'A venue of the map and its routine, from the game\'s own files: the activities laid out there with their hours, the anim scene each plays by name and the things it puts in a hand, the people who belong there with their day (in-game hours, 0 to 24), the named crowds ("nine 1 nine high") and the anim scenes its scripts play. which: a name, a position, or an entity (default: the venue nearest the player); of a chain, the nearest branch. hour: another hour than now. seen (on some venues and people): what a survey of the running game found there. A schedule says who the game wants there: v.live() reads who is there. An activity whose name the files do not give is its hash.',
    example: 'const v = await world.venue("Jacob\'s Tavern"); return { kind: v.kind, activities: v.activities, people: v.people }' },
  { name: 'world.venues', sig: 'await world.venues({ kind, name, near = me, radius, limit = 20 } = {})', returns: '[{ name, kind, pos, distanceM, spots, people, scenes }] nearest first',
    tags: ['venues', 'find the nearest nightclub', 'nightclub', 'nearest bar', 'nearest gym', 'nearest shop', 'nearest hospital', 'list of places', 'shops', 'clubs', 'where can people hang out', 'places with a routine'],
    summary: 'The venues that have a routine of their own, nearest first. kind: bar, nightclub, diner, fast food, convenience store, gas station, gym, police station, hospital, hotel, beach, marina, church, garage, ... radius in metres.',
    example: 'return await world.venues({ kind: "gym", limit: 3 })' },
  { name: 'Venue.live', sig: 'await v.live({ radius? } = {})', returns: '{ people: [{ ped, model, id?, doing, at, inside }], counts: { activity: n }, hour, state }',
    tags: ['who is in the bar now', 'who is in the store now', 'who is in the shop', 'who is there', 'customers', 'running scenarios', 'venue now'],
    summary: 'Who is at the venue in the running game and what each is doing, by the game\'s own names, read at the venue\'s place wherever the player is. id: one of the venue\'s own people, by the game\'s record of them. The game only fills a venue near the player: v.goto() first, and give it some ten seconds.',
    example: 'const v = await world.venue("Ajax Gym"); await v.goto(); await sleep(10000); return await v.live()' },
  { name: 'Venue.check', sig: 'await v.check({ live, hour } = {})', returns: '{ matched, cast, spot, timed, closed, offScript, furniture, nextDoor, extra, missing, expected, openSpots, shutSpots, found, absent, hour }',
    tags: ['compare venue', 'does it match', 'is it open', 'missing staff'],
    summary: 'What runs at the venue against what the map says for this hour: cast (its own people doing what their schedule says), spot (people on a spot of the map while it is open; timed of them have fixed hours), closed (on one outside its hours), nextDoor (what the map has at a neighbour), extra (activities the map does not have), missing (its own people the game has not put there). live: an earlier answer of v.live(); hour: hold it against another hour.',
    example: 'const v = await world.venue("Vice City Hospital"); await v.goto(); await sleep(10000); const c = await v.check(); return { matched: c.matched, extra: c.extra, missing: c.missing }' },
  { name: 'Venue.start', sig: 'await v.start(activity, { cast, count = 1, hour } = {})', returns: '{ placed: [{ ped, model, doing, asked, at, how }], asked, state, reason?, clear() }', changes: 'peds',
    tags: ['start a scene in the bar', 'someone cleans the counter', 'put a bartender', 'staff the shop', 'start the routine'],
    summary: 'Starts one of the venue\'s own activities on its own spots, with your cast (peds or model names) or with people like those the game has there (else passers-by), and reads back what each is doing. cast: a ped fills one place, so too few of them for count is "partial" with the reason; a model name is used as often as count asks. activity: a word of its name ("clean_counter"). Only spots open at the hour are used (hour, else the clock).',
    example: 'const v = await world.venue("Frank\'s Waffles"); await v.goto(); const s = await v.start("clean_counter"); return s.placed.map(p => p.doing)' },
  { name: 'Venue.fill', sig: 'await v.fill({ count = 8, hour, crowd } = {})', returns: '{ placed: [{ ped, model, doing, asked, at, how }], asked, state, reason?, clear() }', changes: 'peds',
    tags: ['fill the club', 'make it busy', 'populate the venue', 'crowd', 'open for business', 'extras in the bar'],
    summary: 'Fills the venue as the game would at an hour: people like those the game has there (else passers-by), spread over the activities open then, each read back by name. crowd: one of v.crowds (another word is refused, with the list). count 1 to 24; clear() on the answer takes them away.',
    example: 'const v = await world.venue("NINE1NINE"); await v.goto(); const f = await v.fill({ count: 6, hour: 23 }); return f.placed.map(p => [p.model, p.doing])' },
];

const DEFAULT = ['a_f_x_aa_genpopbasic_mixed_mixed_low_00', 'a_m_x_aa_genpopbasic_mixed_mixed_low_00'];

export function install({ calls, call1, point, me, sleep, GtaError, Entity, round, globals }) {
  const need = () => { const M = venueMap(); if (!M) throw new GtaError('world.venue: the map of venues is not built on this machine: node tools/data/extract-venues.mjs'); return M; };
  const clockHour = async () => { const [h, m] = await calls([{ name: 'GET_CLOCK_HOURS', args: [] }, { name: 'GET_CLOCK_MINUTES', args: [] }]); return Number(h) + Number(m) / 60; };
  const hourOf = async h => { if (h === undefined) return round(await clockHour(), 2); if (!(h >= 0 && h < 24)) throw new GtaError('hour is 0 to 24, in the game\'s time.'); return h; };

  class Venue {
    constructor(v, hour, extra) {
      Object.defineProperty(this, 'record', { value: v, enumerable: false });
      const activities = {};
      for (const s of spotsOf(v)) { const k = activityOf(s.type) || {}, a = activities[s.doing] ||= { spots: 0, hours: [], ...(k.is ? { is: k.is } : {}), scenes: (k.scenes || []).map(x => x.name), ...(k.props?.length ? { props: k.props.slice(0, 4) } : {}) }; a.spots++; if (s.room && !(a.rooms ||= []).includes(s.room)) a.rooms.push(s.room); const h = s.hours ? s.hours.map(([a, b]) => `${a}-${b}`).join(', ') : 'always'; if (!a.hours.includes(h)) a.hours.push(h); }
      const all = spotsOf(v);
      Object.assign(this, { name: v.name, kind: v.kind, pos: v.pos, hour, openSpots: spotsOf(v, { hour }).length, spotsInAll: all.length, activities,
        people: castOf(v).map(c => ({ id: c.id, who: c.who.slice(0, 3), does: [...new Set(c.day.flatMap(d => d.does))].slice(0, 5), hours: c.day.map(d => `${d.from}-${d.to}`), ...(c.day[0].room ? { room: c.day[0].room } : {}), ...(c.seen ? { seen: c.seen } : {}), now: castOf(v, { hour }).some(o => o.id === c.id) })),
        crowds: [...new Set(all.map(s => s.crowd).filter(Boolean))], scenes: v.scripts || [], ...extra });
      const seen = seenOf(v);
      if (seen) this.seen = { visits: seen.visits, ...(seen.visits.length && seen.visits.every(x => x.expected && !x.there) ? { note: 'the game had put none of its own people here on any visit: the files give no reason, it may wait for a point in the story' } : {}) };
    }
    spots(q) { return spotsOf(this.record, q); }
    cast(q) { return castOf(this.record, q); }
    get reach() { const p = this.record.pos; return Math.min(150, Math.max(25, ...spotsOf(this.record).map(s => Math.hypot(s.pos[0] - p[0], s.pos[1] - p[1]) + 4), ...castOf(this.record).flatMap(c => c.day.map(d => Math.hypot(d.at[0] - p[0], d.at[1] - p[1]) + 4)))); }
    // To a spot of the venue itself: always on its floor, and the right branch of a chain (a name goes to any of them).
    async goto() {
      const p = this.record.pos, all = this.spots().filter(s => !s.crowd && !s.needs), stand = s => /^stand/i.test(s.doing) ? 0 : 5;
      const s = (all.some(s => s.inside) ? all.filter(s => s.inside) : all).sort((a, b) => stand(a) + Math.hypot(a.pos[0] - p[0], a.pos[1] - p[1]) - stand(b) - Math.hypot(b.pos[0] - p[0], b.pos[1] - p[1]))[0];
      const to = s?.pos ?? castOf(this.record).find(c => c.day[0].inside)?.day[0].at ?? p;
      // Coming from the other end of the map, the place can take longer to load than a hop in the neighbourhood waits.
      const go = () => me.teleport(to, { layer: 'nearest', timeoutMs: 20000 });
      // What the first try asked for goes on loading, so a second one can find it. A second failure is the answer.
      try { return await go(); } catch (e) { if (!/no-ground|timed_out|did not load/i.test(e.message)) throw e; await sleep(1500); return await go(); }
    }
    async live({ radius = this.reach } = {}) {
      const at = this.record.pos, a = await globals.world.activity(at, { radius });
      // Which of the venue's own people is which ped, by the game's own list of the people it keeps.
      const mine = castOf(this.record).filter(c => c.kept), ids = new Map();
      if (mine.length) {
        const who = await calls(mine.map(c => ({ name: '_QUERY_PERSCHAR_INDEX_FROM_HASH', args: [Number(c.id)] })));
        const peds = await calls(who.map(w => ({ name: '_GET_PERSCHAR_PED_INDEX', args: [w] })));
        peds.forEach((p, i) => { const h = p && (p.handle || p); if (h && !/^0x0+(?::|$)/i.test(String(h))) ids.set(String(h).toLowerCase(), mine[i].id); });
      }
      const people = a.people.map(p => ({ ped: p.ped, model: p.ped.label, ...(ids.has(String(p.ped.handle).toLowerCase()) ? { id: ids.get(String(p.ped.handle).toLowerCase()) } : {}), doing: p.doing, ...(p.type ? { type: p.type } : {}), at: p.at }));
      return { people, counts: a.doing, hour: round(await clockHour(), 2), state: 'verified' };
    }
    // live: a reading made before, to hold it against another hour or another venue's map.
    async check({ live, hour } = {}) { const l = live || await this.live(), h = hour === undefined ? l.hour : await hourOf(hour); return { hour: h, ...compareVenue(this.record, h, l.people) }; }
    async start(activity, opts = {}) {
      noLostOptions(opts, ['cast'], 'venue.start', GtaError);
      const { cast, count = 1, hour } = opts;
      if (!activity || typeof activity !== 'string') throw new GtaError(`venue.start(activity): one of ${Object.keys(this.activities).slice(0, 12).join(', ')}`);
      return await place(this, this.spots({ doing: activity, hour: await hourOf(hour) }), { cast, count, word: activity });
    }
    async fill({ count = 8, hour, crowd } = {}) {
      if (crowd !== undefined && !this.crowds.includes(crowd)) throw new GtaError(`venue.fill: ${this.name} has no crowd "${crowd}". ${this.crowds.length ? 'It has: ' + this.crowds.join(', ') + '.' : 'It has no named crowds: leave crowd out.'}`);
      const spots = this.spots({ hour: await hourOf(hour), ...(crowd !== undefined ? { crowd } : {}) });
      // A few of each activity before more of the same, inside before outside.
      const seen = {}, rank = spots.map(s => [s, (seen[s.doing] = (seen[s.doing] || 0) + 1) + (s.inside ? 0 : 100)]);
      return await place(this, rank.sort((a, b) => a[1] - b[1]).map(([s]) => s), { count, word: 'this hour' });
    }
  }

  async function place(venue, all, { cast, count, word }) {
    if (!Number.isInteger(count) || count < 1 || count > 24) throw new GtaError('count is 1 to 24.');
    const given = cast === undefined ? null : [].concat(cast), asked = given ? Math.max(count, given.length) : count;
    // A name that got lost on the way must not turn into a stranger.
    const lost = given ? given.findIndex(c => !(c instanceof Entity ? typeof c.usePoint === 'function' : typeof c === 'string' && c.trim())) : -1;
    if (given && (!given.length || lost >= 0)) throw new GtaError(`venue.start: cast ${given.length ? `[${lost}] is ${given[lost] instanceof Entity ? 'not a person' : JSON.stringify(given[lost]) ?? String(given[lost])}` : 'is empty'}. It takes peds or model names; leave cast out for people like those the game has there.`);
    // One person fills one place, also when named twice; a model is a kind of person, and there can be more of those.
    const line = given?.filter((c, i) => !(c instanceof Entity) || given.findIndex(o => o instanceof Entity && String(o.handle) === String(c.handle)) === i), kinds = line?.filter(c => !(c instanceof Entity));
    let turn = 0;
    const spots = all, placed = [], failed = [], taken = [];
    const there = (await globals.world.activity(venue.pos, { radius: venue.reach })).people, live = there.map(p => p.at).filter(Boolean);
    // The files name who may use a spot by ids of the game's population, which spawning does not take (0x321ED9A2 at a diner's
    // counter was refused). So: the kinds of people the game has put here itself, else passers-by.
    const locals = [...new Set(there.map(p => p.ped.label).filter(l => /^a_[fm]_/.test(l || '')))], guests = locals.length ? locals : DEFAULT;
    // Work is done by staff ("s_m_x_aa_bartenderdive_00") when the game has some there.
    const staff = [...new Set(there.map(p => p.ped.label).filter(l => /^s_[fm]_/.test(l || '')))];
    const clear = async () => { let n = 0; for (const p of placed) if (p.ours) { await p.ped.delete().catch(() => {}); n++; } return n; };
    for (const s of spots) {
      if (placed.length >= asked || failed.length >= 8) break;
      if ([...taken, ...live].some(p => Math.hypot(p[0] - s.pos[0], p[1] - s.pos[1]) < 0.8)) continue;
      if (line && !line.length) { if (!kinds.length) break; line.push(kinds[turn++ % kinds.length]); }
      const who = line?.[0], ours = !(who instanceof Entity);
      const pool = staff.length && activityOf(s.type)?.is === 'Working' ? staff : guests;
      let ped = null;
      try {
        ped = ours ? await globals.spawn.ped(who || pool[placed.length % pool.length], { at: s.pos, heading: s.headingDeg }) : who;
        const type = s.of ? s.of[0] : s.type, r = await ped.usePoint({ pos: s.pos, headingDeg: s.headingDeg, type, doing: s.doing }, { only: s.of || [s.type] });
        const now = await ped.doing();
        // Another activity than the one asked for is not that one, however busy the ped looks.
        if (!now.hash || !(s.of || [s.type]).includes(now.hash)) throw new Error(`does ${now.doing ?? 'nothing'} instead`);
        taken.push(s.pos);
        placed.push({ ped, model: ped.label, doing: now.doing, asked: s.doing, at: s.pos, how: r.how, ours });
        line?.shift();
      } catch (e) { if (line) line.push(line.shift()); failed.push(`${s.doing}: ${e.message}`); if (ped && ours) await ped.delete().catch(() => {}); }
    }
    return { placed, asked, state: placed.length >= asked ? 'verified' : placed.length ? 'partial' : 'failed',
      ...(placed.length < asked ? { reason: failed.slice(0, 3).join('; ') || (line && !line.length ? `the cast is ${placed.length} ${placed.length === 1 ? 'person' : 'people'}, each fills one place: give more, or model names` : spots.length ? 'the other spots are taken' : `no spot of ${venue.name} is for "${word}" at this hour; it has ${Object.keys(venue.activities).slice(0, 12).join(', ')}`) } : {}), clear };
  }

  return { into: { world: {
    async venues(opts = {}) {
      need();
      const { kind, name, near = me, radius, limit = 20 } = opts;
      noLostOptions(opts, ['near'], 'world.venues', GtaError);
      for (const k of ['kind', 'name']) if (k in opts && !/[\p{L}\p{N}]/u.test(opts[k] ?? '')) throw new GtaError(`world.venues: ${k} is given but empty. Leave it out, or give it a value.`);
      const at = await point(near);
      if (kind && !findVenues({ kind, limit: 1 }).length) throw new GtaError(`world.venues: no kind of venue is called "${kind}". Kinds: ${[...new Set(findVenues({ limit: 1e4 }).map(v => v.kind))].join(', ')}.`);
      return findVenues({ kind, name, near: at, radius, limit }).map(v => ({ name: v.name, kind: v.kind, pos: v.pos, distanceM: round(Math.hypot(v.pos[0] - at[0], v.pos[1] - at[1]), 0), spots: v.spots?.length || 0, people: v.cast?.length || 0, scenes: v.scripts?.reduce((n, s) => n + s.scenes.length, 0) || 0 }));
    },
    async venue(...args) {
      need();
      const which = oneOrAll(args, 'world.venue', "a venue's name, a position or an entity", GtaError, 'the venue nearest the player') ?? me, { hour } = args[1] ?? {};
      const named = typeof which === 'string' && !/^(?:0x|[a-z]+:\d)/i.test(which), at = await point(named ? me : which), v = findVenues({ ...(named ? { name: which } : { radius: 200 }), near: at, limit: 1 })[0];
      if (!v) { const like = findVenues({ near: at, limit: 5 }).map(v => v.name); throw new GtaError(named ? `world.venue: no venue called "${which}" has a routine in the game's files. Nearest: ${like.join(', ')}. world.venues({ kind }) lists them.` : 'world.venue: no venue within 200 m.'); }
      return new Venue(v, await hourOf(hour));
    },
  } } };
}

export const checks = [
  { name: 'game: what runs at a venue matches its map, and not the map of another hour or another gym', in: ['game'], changes: true, waits: 'by night nobody with day hours may come', code: `
      const from = await me.pos(), was = await game.clock(), v = await world.venue("Ajax Gym"), bank = await world.venue("Druthers State Bank");
      try {
        await game.setClock(10, 30); await v.goto();
        // By day until its people are at their posts, 36 s at most. By night it is asked who does not come: half as long again as they took by day.
        const t0 = Date.now(); let day, c; do { await sleep(2500); day = await v.live(); c = await v.check({ live: day }); } while (!(c.cast >= 3 && c.timed >= 4 && c.closed === 0 && c.extra <= 3) && Date.now() - t0 < 36000);
        const cameMs = Date.now() - t0, wrongHour = await v.check({ live: day, hour: 4.5 }), gym = await world.venue("Dynamix Fitness");
        // Another gym has the same activities. Its map is laid over this place so that one of its spots lies exactly on one
        // of the people seen, for every such pair, and the best fit counts: a match by kind or by luck would show here.
        const others = day.people.filter(p => p.type && !p.id).map(({ id, ...p }) => p), pairs = others.flatMap(p => gym.spots().filter(s => s.type === p.type || s.of?.includes(p.type)).map(s => s.pos.map((x, i) => x - p.at[i])));
        let fit = 0; for (const d of pairs) fit = Math.max(fit, (await gym.check({ live: { ...day, people: others.map(p => ({ ...p, at: p.at.map((x, i) => x + d[i]) })) } })).spot);
        const names = c.found.filter(f => f.as === "cast" || f.as === "spot").map(f => f.model + ": " + f.doing);
        log({ hour: c.hour, cast: c.cast, spot: c.spot, timed: c.timed, closed: c.closed, extra: c.extra, missing: c.missing, expected: c.expected }, names);
        await expect("at least three of its own people are at their post, by the game's record of them", c.cast >= 3);
        await expect("at least four others are on spots of the map with fixed hours", c.timed >= 4);
        await expect("nobody is on a spot that is shut now", c.closed === 0);
        await expect("few activities are not in the map", c.extra <= 3);
        log("the same reading at half past four", { timed: wrongHour.timed, closed: wrongHour.closed }, "another gym's map, laid over this place", { ways: pairs.length, best: fit, own: c.spot });
        await expect("held against the wrong hour, those spots count as shut", wrongHour.closed >= 4 && wrongHour.timed === 0);
        await expect("another gym's map could be laid over it in at least one way", pairs.length > 0);
        await expect("and at its best fits less than half as many people as the venue's own map", fit * 2 < c.spot);
        // The hour itself: away, so that the place empties, and back in the night.
        await bank.goto(); await game.setClock(4, 30); await sleep(3000); await v.goto(); await sleep(Math.max(9000, cameMs * 1.5));
        const night = await v.check({ live: await v.live() });
        log("at night", { hour: night.hour, cast: night.cast, timed: night.timed, closed: night.closed, spot: night.spot });
        await expect("in the night the spots with day hours are empty", night.timed + night.closed <= 1 && night.timed + night.closed < c.timed);
        return true;
      } finally { await game.setClock(was.hours, was.minutes); await me.teleport(from, { timeoutMs: 20000 }).catch(e => log("the way back:", e.message)); }` },
  { name: 'game: people are read at the place asked about, not around the player', in: ['game'], changes: true, code: `
      const from = await me.pos(); let p;
      try {
        await (await world.venue("Jacob's Tavern")).goto();
        p = await spawn.ped("a_m_x_aa_genpopbasic_mixed_mixed_low_00", { hold: true }); await sleep(500);
        const at = await p.pos(), far = [at[0] + 45, at[1], at[2] + 1];
        await me.teleport(far); await sleep(800);
        const mine = await me.pos(), there = await world.activity(at, { radius: 8 }), around = await world.activity(me, { radius: 8 });
        const has = a => a.people.some(q => String(q.ped.handle) === String(p.handle));
        log({ playerIsAwayM: Math.hypot(mine[0] - at[0], mine[1] - at[1]), there: there.people.length, around: around.people.length });
        await expect("the player stands more than 30 m from the place", Math.hypot(mine[0] - at[0], mine[1] - at[1]) > 30);
        await expect("our person is read at the place", has(there));
        await expect("and not around the player", !has(around));
        const player = String((await me.ref()).handle ?? await me.ref());
        await expect("the player is not among them", ![...there.people, ...around.people].some(q => String(q.ped.handle) === player));
        await expect("everybody read is within the radius of the place", there.people.every(q => q.distanceM <= 8));
        return true;
      } finally { if (p) await p.delete().catch(() => {}); await me.teleport(from, { timeoutMs: 20000 }).catch(e => log('the way back:', e.message)); }` },
  { name: 'game: a venue starts its own activity with a cast, and refuses at a shut hour and for a word it does not have', in: ['game'], changes: true, code: `
      const from = await me.pos(); let s, bob;
      try {
        const v = await world.venue("Frank's Waffles"); await v.goto(); await sleep(3000);
        s = await v.start("clean_counter", { count: 2 });
        const now = await Promise.all(s.placed.map(p => p.ped.doing())), at = await Promise.all(s.placed.map(p => p.ped.pos()));
        log(s.state, s.reason, now.map(n => n.doing), s.placed.map(p => p.how));
        await expect("two people are placed", s.placed.length === 2);
        await expect("the game says both clean the counter", now.every(n => n.doing === "stand_clean_counter"));
        await expect("each is on a spot of the venue", at.every((p, i) => Math.hypot(p[0] - s.placed[i].at[0], p[1] - s.placed[i].at[1]) < 1.5));
        await s.clear(); s = null;
        bob = await spawn.ped("a_m_x_aa_genpopbasic_mixed_mixed_low_00", { hold: true });
        const one = await v.start("clean_counter", { cast: [bob], count: 2 }), does = await bob.doing(); log(one.state, one.placed.length, one.reason, does.doing);
        await expect("one person fills one of two places, and the other is said to be missing", one.state === "partial" && one.placed.length === 1 && /each fills one place/.test(one.reason) && does.doing === "stand_clean_counter");
        const lost = await v.start("clean_counter", { cast: [undefined] }).then(() => null, e => e.message); log(lost);
        await expect("a cast with nobody in it is refused", (lost || "").includes("cast [0] is undefined"));
        const none = await v.start("juggling"); log(none.state, none.reason);
        await expect("a word the venue has no spot for places nobody", none.state === "failed" && none.placed.length === 0);
        const timed = v.spots().find(q => q.hours && q.hours.every(([a, b]) => a < b)) ?? null, w = timed ? v : await world.venue("Vice City Hospital"), q = timed ?? w.spots().find(q => q.hours && q.hours.every(([a, b]) => a < b));
        const shut = [...Array(24).keys()].find(h => !w.spots({ doing: q.doing, hour: h }).length), no = shut === undefined ? null : await w.start(q.doing, { hour: shut });
        log(q.doing, q.hours, shut, no?.state, no?.reason);
        await expect("at an hour none of its spots is open, nobody is placed", no !== null && no.state === "failed" && no.placed.length === 0);
        return true;
      } finally { if (s) await s.clear(); if (bob) await bob.delete().catch(() => {}); await me.teleport(from, { timeoutMs: 20000 }).catch(e => log('the way back:', e.message)); }` },
  { name: 'game: a venue is filled as at an hour, each person read back by name, and emptied again', in: ['game'], changes: true, code: `
      const from = await me.pos(); let f;
      try {
        const v = await world.venue("Frank's Waffles"); await v.goto(); await sleep(3000);
        const no = await v.fill({ count: 2, crowd: "no such crowd" }).then(r => r, e => e.message); log(no);
        await expect("a crowd the venue does not have is refused", typeof no === "string" && no.includes('no crowd "no such crowd"'));
        f = await v.fill({ count: 5, hour: 12 });
        const now = await Promise.all(f.placed.map(p => p.ped.doing())); log(f.state, f.reason, now.map(n => n.doing));
        await expect("five people are placed", f.placed.length === 5);
        await expect("each does what its spot is for", now.every((n, i) => n.doing === f.placed[i].doing && n.doing));
        await expect("they do at least three different things", new Set(now.map(n => n.doing)).size >= 3);
        const live = await v.live(), ours = f.placed.map(p => String(p.ped.handle));
        await expect("the venue's own reading finds all five", ours.every(h => live.people.some(p => String(p.ped.handle) === h)));
        const peds = f.placed.map(p => p.ped); await f.clear(); f = null; await sleep(300);
        await expect("and none is left after clear()", (await Promise.all(peds.map(p => p.exists()))).every(e => !e));
        return true;
      } finally { if (f) await f.clear(); await me.teleport(from, { timeoutMs: 20000 }).catch(e => log('the way back:', e.message)); }` },
];
