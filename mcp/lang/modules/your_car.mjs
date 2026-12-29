// (Named so that it loads after voice.mjs, whose radio it adds to.)
// What players ask of a car that no other call does: the roof of a convertible, the tank, and the song on its radio.
export const api = [
  { name: 'Vehicle.roof', sig: 'vehicle.roof("down" | "up", { instant = false } = {})  |  vehicle.roof()', returns: '{ roof: "up" | "down" | "moving", state, reason? }', changes: 'vehicle',
    tags: ['open the roof', 'roof down', 'top down', 'convertible', 'put the top down', 'close the roof', 'soft top', 'drop the top', 'cabrio'],
    summary: 'The folding roof of a convertible, up or down, and waits until it is there (instant: at once). It folds for all to see with somebody at the wheel and the engine on, in about 7 seconds; on a parked car it changes at once after 2. Without a word it only reads. A car whose roof does not move says so: facts.query("vehicle", { query: "convertible" }) lists those that have one.',
    example: 'const car = await spawn.vehicle("convertible", { inside: false }); return await car.roof("down")' },
  { name: 'Vehicle.fuel', sig: 'vehicle.fuel(percent)  |  vehicle.fuel()', returns: '{ percent, liters, holdsLiters, state, reason? }', changes: 'vehicle',
    tags: ['fuel', 'refuel', 'fill the tank', 'full tank', 'gas', 'petrol', 'gas tank', 'empty the tank', 'out of gas', 'run out of fuel', 'how much fuel'],
    summary: 'How full a vehicle\'s tank is, 0 to 100; with a number it is filled or emptied to that. Read back from the game. Driving uses no fuel in this game, a leak does.',
    example: 'const car = await spawn.vehicle("bogan", { inside: false }); return await car.fuel(100)' },
  { name: 'radio.song', sig: 'radio.song(vehicle = the player\'s)', returns: '{ song, artist, station, state, reason? }',
    tags: ['what song is this', 'which song', 'name of the song', 'who sings this', 'song on the radio', 'what is playing', 'current track', 'artist'],
    summary: 'The song that plays on the radio of a car, by title and artist. Between songs (a host, news, an advertisement) there is none and it says so. radio.now() names the station and facts.get("radio", station) has its whole list.',
    example: 'const car = (await me.vehicle()) ?? await spawn.vehicle("bogan"); await sleep(1500); return await radio.song(car)' },
  { name: 'radio.volume', sig: 'radio.volume(percent, vehicle = the player\'s)', returns: '{ percent, state, reason? }', changes: 'vehicle',
    tags: ['turn the radio down', 'radio louder', 'radio quieter', 'mute the radio', 'lower the music', 'music volume in the car', 'radio volume'],
    summary: 'How loud the radio of one car is, 0 (silent) to 100 (the usual, and the loudest). The other sounds of the game keep the volume of its settings menu. Another station or none: radio.tune.',
    example: 'const car = (await me.vehicle()) ?? await spawn.vehicle("bogan"); const r = await radio.volume(20, car); await radio.volume(100, car); return r' },
];

export function install(ctx) {
  const { GtaError, call1, round, sleep, handleOf, Entity } = ctx;
  const ROOF = { 0: 'up', 1: 'moving', 2: 'down', 3: 'moving', 5: 'up', 6: 'down' };
  const carOf = async (v, call) => { const car = v ?? await ctx.globals.me.vehicle(); if (!(car instanceof Entity)) throw new GtaError(`${call}: the player sits in no vehicle; name one: ${call}(..., car).`); return car; };
  const Vehicle = {
    async roof(how, { instant = false } = {}) {
      if (how !== undefined && !['up', 'down', 'open', 'closed', 'close'].includes(how)) throw new GtaError('vehicle.roof: "down" or "up".');
      await handleOf(this);
      const want = how && (['down', 'open'].includes(how) ? 'down' : 'up'), read = async () => ROOF[Number(await call1('GET_CONVERTIBLE_ROOF_STATE', this))] ?? 'up';
      if (want && !await call1('IS_VEHICLE_A_CONVERTIBLE', this, false)) return { roof: await read(), state: 'failed', reason: 'this car has no roof that moves; facts.query("vehicle", { query: "convertible" }) lists those that have one' };
      if (want) await call1(want === 'down' ? 'LOWER_CONVERTIBLE_ROOF' : 'RAISE_CONVERTIBLE_ROOF', this, !!instant);
      let now = await read();
      for (let i = 0; want && now !== want && i < 60; i++) {
        // It only folds in view with somebody at the wheel and the engine on; on a parked car it is changed at once.
        if (i === 10 && now === (want === 'down' ? 'up' : 'down')) await call1(want === 'down' ? 'LOWER_CONVERTIBLE_ROOF' : 'RAISE_CONVERTIBLE_ROOF', this, true);
        await sleep(200); now = await read();
      }
      return { roof: now, state: !want || now === want ? 'verified' : 'partial', ...(!want || now === want ? {} : { reason: 'the roof did not get there within 12 s' }) };
    },
    async fuel(percent) {
      if (percent !== undefined && !(Number.isFinite(percent) && percent >= 0 && percent <= 100)) throw new GtaError('vehicle.fuel: how full, from 0 to 100, or nothing to read it.');
      await handleOf(this);
      const read = async () => { const r = await ctx.globals.native.call('_GET_VEHICLE_PETROL_CAPACITY_AND_LEVEL', [this, { buf: 8, name: 'c' }, { buf: 8, name: 'l' }], { read: { c: { v: [0, 'float'] }, l: { v: [0, 'float'] } } }), b = r.buffers ?? {}; return { holds: Number(b.c?.fields?.v) || 0, has: Number(b.l?.fields?.v) || 0 }; };
      if (percent !== undefined) { await call1('_SET_PETROL_LEVEL_FRACTION', this, percent / 100); await sleep(100); }
      const t = await read(), now = t.holds ? t.has / t.holds * 100 : 0;
      if (!t.holds) return { percent: 0, liters: 0, holdsLiters: 0, state: 'failed', reason: 'this vehicle has no tank' };
      const ok = percent === undefined || Math.abs(now - percent) < 2;
      return { percent: round(now, 1), liters: round(t.has, 1), holdsLiters: round(t.holds, 1), state: ok ? 'verified' : 'partial', ...(ok ? {} : { reason: 'the game reads another level' }) };
    },
  };
  const radio = {
    async song(vehicle) {
      const car = await carOf(vehicle, 'radio.song'), text = async id => { if (!id || id === '0') return null; const t = await ctx.globals.hud.label(id).catch(() => null); return typeof t === 'string' ? t : t?.text ?? null; };
      const song = await text(await call1('_FIND_ENTITY_RADIO_SONG_TEXT', car)), artist = await text(await call1('_FIND_ENTITY_RADIO_ARTIST_TEXT', car));
      const station = await ctx.globals.radio.now().then(r => r.name ?? r.station ?? null, () => null);
      return { song, artist, station, state: song ? 'verified' : 'failed', ...(song ? {} : { reason: 'no song plays there now: the radio is off, or between songs' }) };
    },
    async volume(percent, vehicle) {
      if (!(Number.isFinite(percent) && percent >= 0 && percent <= 100)) throw new GtaError('radio.volume: how loud, from 0 to 100.');
      const car = await carOf(vehicle, 'radio.volume'), took = !!await call1('_SET_ENTITY_RADIO_VOLUME', car, percent / 100, false);
      return { percent, state: took ? 'dispatched' : 'failed', ...(took ? {} : { reason: 'this vehicle has no radio that plays' }) };
    },
  };
  return { into: { Vehicle, radio } };
}

const CAR = 'const p = await me.pos(); const car = await spawn.vehicle(MODEL, { at: [p[0] + 5, p[1], p[2]], inside: false }); try { ', END = ' } finally { await car.delete() }';
export const checks = [
  { name: 'the roof of a convertible goes down and up, a car without one says so', in: ['game'], changes: true, timeoutS: 90, code: CAR.replace('MODEL', '"convertible"') + 'const a = await car.roof("down"), b = await car.roof("up", { instant: true }), other = await spawn.vehicle("bogan", { at: [p[0] - 5, p[1], p[2]], inside: false }), c = await other.roof("down"); await other.delete(); log(a, b, c); return a.state === "verified" && a.roof === "down" && b.roof === "up" && c.state === "failed" && /no roof that moves/.test(c.reason)' + END },
  { name: 'a tank is emptied and filled', in: ['game'], changes: true, code: CAR.replace('MODEL', '"bogan"') + 'const a = await car.fuel(25), b = await car.fuel(100), c = await car.fuel(); log(a, b, c); return a.state === "verified" && Math.abs(a.percent - 25) < 2 && c.percent > 98 && c.holdsLiters > 10' + END },
  { name: 'the radio of a car is turned down and up again', in: ['game'], changes: true, code: CAR.replace('MODEL', '"bogan"') + 'const a = await radio.volume(20, car), b = await radio.volume(100, car); log(a, b); return a.percent === 20 && b.percent === 100 && [a, b].every(r => ["verified", "dispatched"].includes(r.state))' + END },
  { name: 'a roof or a tank that makes no sense is refused', in: ['game'], changes: true, code: CAR.replace('MODEL', '"bogan"') + 'let n = 0; for (const f of [() => car.roof("sideways"), () => car.fuel(140), () => radio.volume(200, car)]) try { await f() } catch { n++ } return n === 3' + END },
];
