// The doors of buildings: which there are, whether they are open or locked, and opening, shutting, locking them.
//
// The game keeps a record of every door that is loaded (addon/src/engine/doors.cpp reads them). Its own rules move a door
// for whoever walks up to it and shut it two seconds later; a door that was opened here stays as it was put until
// door.release() or until the addon unloads.
import { tidy } from '../check_tidy.mjs';
import { onOff } from '../onoff.mjs';
import { noLostOptions } from '../given.mjs';
const tags = ['door', 'doors', 'building', 'house', 'room', 'gate', 'garage door', 'front door', 'entrance', 'open the door', 'close the door', 'shut', 'lock the door', 'unlock', 'locked', 'locked in', 'keep out', 'let me in', 'get in', 'slam'];

export const api = [
  { name: 'world.doors', sig: 'world.doors(where = me, { radius = 30, max = 24, locked, open } = {})', in: ['game'], returns: '[Door]: each { id, name, pos (the middle of the leaf), widthM, heightM, distanceM, open: 0..1, locked, stuck?, broken?, entity }',
    tags: ['nearby doors', 'which doors', ...tags],
    summary: 'The doors of buildings near a point (default: near the player), nearest first, from the game\'s own records: how far each stands open (0 shut, 1 open), and whether it is locked. locked: true or open: false keeps only those. Each is a Door: door.open(), door.close(), door.lock(), door.unlock(), door.release(). Doors are there only where the game has loaded the building, within a few hundred metres of the player. For ways in without a door, and what is a window: world.openings. A vehicle\'s doors: car.doors().',
    example: 'const doors = await world.doors(me, { radius: 40 }); for (const d of doors) await d.lock(); return doors' },
  { name: 'world.door', sig: 'world.door(which = me, { radius = 12 } = {})', in: ['game'], returns: 'Door', tags,
    summary: 'One door: the nearest to the player, an entity, a point or a named place, or the one with this object or id. The way to open, shut or lock a building\'s door: (await world.door()).open().',
    example: 'const door = await world.door(me, { radius: 100 }); await door.open(); return await door.state()' },
  { name: 'Door.open', sig: 'door.open({ share = 1, away, toward, instant = false, hold = true } = {})', in: ['game'], returns: '{ open, locked, wasLocked, state, reason? }', required: ['state'], changes: 'the door, until door.release()', tags: ['ajar', 'swing', 'slide', 'hold open', 'kick open', ...tags],
    summary: 'Open a building\'s door and wait until it stands open: share 0.5 is half way. A locked door is unlocked first (wasLocked says so). It swings away from the player, or away: / toward: an entity or point; instant: true puts it there in one frame. It stays open (hold: false leaves it to the game, which shuts it after two seconds). state "partial" says how far it came when something is in its way.',
    example: 'await me.goto([-2352.7, -5522.4, 7]); await sleep(2000); const door = await world.door(me, { radius: 25 }); return await door.open({ share: 0.5 })' },
  { name: 'Door.close', sig: 'door.close({ lock = false, instant = false } = {})', in: ['game'], returns: '{ open, locked, state, reason? }', required: ['state'], changes: 'the door, until door.release()', tags,
    summary: 'Shut a door, and lock it with lock: true. An unlocked door still opens for whoever walks into it (the player by the game\'s own rules); a locked one does not.', example: 'return await (await world.door(me, { radius: 100 })).close({ lock: true })' },
  { name: 'Door.lock', sig: 'door.lock()', in: ['game'], returns: '{ open, locked, state }', required: ['state'], changes: 'the door, until door.release()', tags, summary: 'Shut the door and lock it: neither the player nor anybody else gets through.', example: 'return await (await world.door(me, { radius: 100 })).lock()' },
  { name: 'Door.unlock', sig: 'door.unlock()', in: ['game'], returns: '{ open, locked, state }', required: ['state'], changes: 'the door, until door.release()', tags, summary: 'Unlock a door, one the game keeps locked too: it opens for whoever walks into it.', example: 'return await (await world.door(me, { radius: 100 })).unlock()' },
  { name: 'Door.release', sig: 'door.release()', in: ['game'], returns: '{ open, closing?, locked, state }', required: ['state'], tags: ['undo', 'give back', ...tags], summary: 'Give the door back to the game: locked or not as it was, and swinging shut if it stood open.', example: 'const door = await world.door(me, { radius: 100 }); await door.open(); await sleep(3000); return await door.release()' },
  { name: 'Door.state', sig: 'door.state()', in: ['game'], returns: '{ id, name, pos, open: 0..1, locked, stuck?, broken?, inUse?, breachable?, loaded }', tags: ['is the door open', 'is it locked', ...tags], summary: 'How the door stands now, read from the game.', example: 'return await (await world.door(me, { radius: 100 })).state()' },
];

const HASH = /^0x[0-9a-f]{1,16}$/i;
const r2 = v => Math.round(v * 100) / 100;

export function install(ctx) {
  const { op, me, Entity, GtaError, point, files, handleOf, sleep } = ctx;

  class Door {
    constructor(row) { this.id = row.id; Object.defineProperty(this, 'row', { value: row, writable: true, enumerable: false }); }
    get name() { return files?.modelName?.(this.row.model) || this.row.model || null; }
    get pos() { return this.row.middle || this.row.pos || null; }
    get entity() { return this.row.entity ? Object.assign(new Entity(this.row.entity), { label: this.name }) : null; }
    toJSON() {
      const r = this.row;
      return { door: this.id, name: this.name, pos: this.pos, ...(r.sizeM ? { widthM: r2(Math.max(r.sizeM[0], r.sizeM[1])), heightM: r2(r.sizeM[2]) } : {}), ...(r.distanceM !== undefined ? { distanceM: r2(r.distanceM) } : {}), open: r2(Math.abs(r.ratio)), locked: r.locked,
        ...(r.stuck ? { stuck: true } : {}), ...(r.broken ? { broken: true } : {}), ...(r.inUse ? { inUse: true } : {}), ...(r.breachable ? { breachable: true } : {}), ...(r.loaded ? {} : { loaded: false }), ...(r.hash ? { hash: r.hash } : {}) };
    }
    async read() {
      const { doors: [row] } = await op('door.list', { ids: [this.id] });
      if (!row) throw new GtaError(`The door ${this.name} (${this.id}) is not loaded any more: doors are there only around the player.`);
      this.row = { ...row, pos: row.pos || this.row.pos, model: row.model || this.row.model };
      return this.row;
    }
    async state() { await this.read(); return this.toJSON(); }
    // Asks for a change and follows the door until it stands there, or stops short of it.
    async change(fields, want) {
      const v = await op('door.set', { door: this.id, ...fields });
      this.row = { ...this.row, ...v.door };
      const target = Math.abs(want), t0 = Date.now();
      let row = this.row, best = Math.abs(row.ratio), since = t0;
      while (want !== undefined && Math.abs(Math.abs(row.ratio) - target) > 0.04 && Date.now() - t0 < 6000) {
        await sleep(60);
        row = await this.read();
        if (Math.abs(Math.abs(row.ratio) - best) > 0.01) { best = Math.abs(row.ratio); since = Date.now(); }
        else if (Date.now() - since > 900) break;
      }
      const there = want === undefined || Math.abs(Math.abs(row.ratio) - target) <= 0.04, lockOk = fields.lock === undefined || row.locked === fields.lock;
      if (v.wasLocked && !row.locked) ctx.also?.('door.open', 'the door was locked, and is unlocked now');
      return { open: r2(Math.abs(row.ratio)), locked: row.locked, ...(v.wasLocked && !row.locked ? { wasLocked: true } : {}), state: there && lockOk ? 'verified' : lockOk && want !== undefined ? 'partial' : 'failed',
        ...(there && lockOk ? {} : { reason: !lockOk ? `the game keeps it ${row.locked ? 'locked' : 'unlocked'}` : row.stuck ? 'the door is held as it stands (stuck)' : row.broken ? 'the door is broken' : 'something is in its way' }) };
    }
    async open({ share = 1, away, toward, instant = false, hold = true } = {}) {
      if (!(share > 0 && share <= 1)) throw new GtaError('door.open: share is more than 0 and at most 1 (1 is wide open). To shut it: door.close().');
      noLostOptions(arguments[0], ['away', 'toward'], 'door.open', GtaError);
      if (away !== undefined && toward !== undefined) throw new GtaError('door.open: give away or toward, not both.');
      const from = toward !== undefined ? { toward: await point(toward) } : { awayFrom: await point(away ?? me) };
      return await this.change({ open: share, ...from, instant, hold }, share);
    }
    async close({ lock = false, instant = false } = {}) { return await this.change({ open: 0, instant: onOff(instant, 'door.close: instant', GtaError), ...(onOff(lock, 'door.close: lock', GtaError) ? { lock: true } : {}) }, 0); }
    async lock() { return await this.change({ open: 0, lock: true }, 0); }
    async unlock() { return await this.change({ lock: false }); }
    async release() {
      const v = await op('door.release', { door: this.id });
      const row = await this.read();
      return { open: r2(Math.abs(row.ratio)), ...(Math.abs(row.ratio) > 0.05 ? { closing: true } : {}), locked: row.locked, state: v.released ? 'verified' : 'failed' };
    }
  }

  const list = async (at, radius, max) => (await op('door.list', { center: at, radius, max })).doors.map(d => new Door(d));
  async function doors(where = me, { radius = 30, max = 24, locked, open } = {}) {
    if (!(radius > 0 && radius <= 1000)) throw new GtaError('world.doors: radius is 1 to 1000 m.');
    if (!Number.isInteger(max) || max < 1 || max > 200) throw new GtaError('world.doors: max is 1 to 200.');
    const all = await list(await point(where), radius, locked === undefined && open === undefined ? max : 512);
    return all.filter(d => (locked === undefined || d.row.locked === locked) && (open === undefined || Math.abs(d.row.ratio) > 0.05 === open)).slice(0, max);
  }
  async function door(which = me, { radius = 12 } = {}) {
    if (which instanceof Door) { await which.read(); return which; }
    if (typeof which === 'string' && HASH.test(which.trim())) {
      const id = '0x' + BigInt(which.trim()).toString(16).toUpperCase();
      if (id.length > 10) { const { doors: [row] } = await op('door.list', { ids: [id] }); if (row) return new Door(row); }
      const near = await list(await me.pos(), 1000, 512), hit = near.find(d => d.row.hash && BigInt(d.row.hash) === BigInt(id));
      if (hit) return hit;
      throw new GtaError(`world.door: no loaded door has the id or hash ${which}. world.doors() lists those that are there.`);
    }
    const at = await point(which);
    if (which instanceof Entity && which !== me) {
      const h = await handleOf(which), mine = (await list(at, 6, 64)).find(d => d.row.entity === h);
      if (mine) return mine;
    }
    const [first] = await list(at, radius, 1);
    if (first) return first;
    const [next] = await list(at, 300, 1);
    throw new GtaError(`world.door: no door within ${radius} m.${next ? ` The nearest is ${next.name}, ${Math.round(next.row.distanceM)} m away at ${JSON.stringify(next.pos)}: world.door(me, { radius: ${Math.ceil(next.row.distanceM) + 1} }).` : ' None is loaded within 300 m: go to a building first.'}`);
  }
  return { into: { world: { doors, door } }, classes: { Door } };
}

const AT = `await me.goto([-2352.7, -5522.4, 7.0]); await until(async () => (await world.doors(me, { radius: 25 })).length > 1, { timeout: 15000 });`;
export const checks = [
  { name: 'a door opens, stays open, shuts and is given back', in: ['game'], changes: true, code: tidy(`
      ${AT} const door = await world.door(), out = [door.name];
      try {
        const a = await door.open(); await sleep(2600); const kept = await door.state(); const half = await door.open({ share: 0.5, instant: true }); const b = await door.close();
        out.push(a, kept.open, half, b); await expect(JSON.stringify(out), a.state === 'verified' && kept.open > 0.95 && half.open > 0.45 && half.open < 0.55 && b.state === 'verified' && b.open < 0.05);
      } finally { out.push(await door.release()); } log(JSON.stringify(out)); return true`) },
  { name: 'a locked door stops the player, an open one lets him through', in: ['game'], changes: true, code: tidy(`
      ${AT} const door = await world.door(), out = []; await door.close({ instant: true });
      const [x, y] = door.pos, walk = async () => { await me.teleport([x, y + 1.7, 7.0], { exact: true }); await me.setHeading(180); await sleep(250); await me.press("forward", { seconds: 2 }); return (await me.pos())[1] - y; };
      try {
        const r = await door.lock(), shut = await walk(); const listed = await world.doors(me, { radius: 25, locked: true });
        const u = await door.unlock(); await door.lock(); const o = await door.open({ instant: true }), through = await walk();
        out.push(r, shut, u, o, through); await expect(JSON.stringify(out), r.state === 'verified' && r.locked && listed.some(d => d.id === door.id) && shut > 0.15 && u.state === 'verified' && !u.locked && o.wasLocked && o.open > 0.95 && through < -0.3);
      } finally { await door.release(); } log(JSON.stringify(out)); return true`) },
  { name: 'a door that is not there, and a wrong share, are refused', in: ['game'], changes: true, code: tidy(`
      let n = 0; for (const f of [() => world.door([-2822.85, -281.13, 3.7], { radius: 2 }), () => world.door("0x1234567890"), () => world.doors(me, { radius: 0 }), async () => { ${AT} return (await world.door()).open({ share: 40 }); }]) { try { await f(); } catch { n++; } }
      await expect(JSON.stringify(n), n === 4); return true`) },
];
