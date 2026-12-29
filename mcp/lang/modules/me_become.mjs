// Playing as somebody else: control, camera and phone go to a person in the world, and back to who the player was.
import { tidy } from '../check_tidy.mjs';

// Tags that a later script finds them by: the character the player was, and who was taken over.
const SELF = 'auteur-self', TAKEN = 'auteur-taken';
const NEAR = 60;             // metres: from further off the ground around them would not be there yet

export const api = [
  { name: 'me.become', sig: 'me.become(ped)  |  me.become(null)', returns: '{ as, back?, state, reason? }', changes: 'player',
    tags: ['play as an npc', 'play as a pedestrian', 'be somebody else', 'become that person', 'control another person', 'play as the clerk', 'be a cop', 'play as the bartender', 'possess', 'take over a person', 'play as a stranger', 'body swap', 'play as an animal', 'be a dog', 'turn me into'],
    summary: 'The player takes over somebody in the world, whoever it is: a passer-by, a clerk, an animal, somebody made with spawn.ped (a dog and an alligator run as they do). Control and camera go to them, me is them from then on, and the character of before stays where they stood. me.become(null) goes back; when you have gone far, the character is brought to you first. Go back before a mission, a save or the end of the game: missions want Jason or Lucia (me.switchTo swaps those two).',
    example: 'const p = await me.pos(); const who = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { at: [p[0] + 3, p[1] + 2, p[2]] }); const r = await me.become(who); await sleep(1500); await me.become(null); return r' },
];

export function install({ GtaError, call1, globals, sleep, handleOf, typed, files, Ped }) {
  const same = (a, b) => String(a?.handle ?? a) === String(b?.handle ?? b);
  const now = () => call1('PLAYER_PED_ID');
  const tagged = async tag => { for (const e of await globals.world.find({ tag })) if (await e.exists()) return e; return null; };
  const model = async e => files.modelName(await e.model()) ?? await e.model();
  const change = async to => {
    await call1('_CHANGE_PLAYER_TO_PED', await call1('GET_PLAYER_INDEX'), to, false, true, false);
    for (let i = 0; i < 30; i++) { if (same(await now(), to)) return true; await sleep(100); }
    return false;
  };
  return { into: { Player: {
    async become(who) {
      if (who === undefined) throw new GtaError('me.become: who, a person of the world; null goes back to who you were.');
      const before = await typed((await now()).handle ?? await now()), was = await tagged(SELF);
      if (who === null) {
        if (!was) return { back: false, ...await this.switchTo('Jason') };
        if (same(was, before)) return { as: await model(was), back: true, state: 'verified' };
        const at = await before.pos(), there = await was.pos();
        if (Math.hypot(at[0] - there[0], at[1] - there[1]) > NEAR) await was.setPos([at[0] + 1.5, at[1], at[2]]);
        const ok = await change(was);
        if (ok) { await was.untag(SELF); await before.untag(TAKEN); }
        return { as: await model(was), back: ok, state: ok ? 'verified' : 'failed', ...(ok ? {} : { reason: 'the game did not give control back: me.switchTo("Jason")' }) };
      }
      await handleOf(who);
      who = await typed(who.handle);
      if (!(who instanceof Ped)) throw new GtaError('me.become: that is no person. For a vehicle: me.enter(car).');
      if (!(await who.health() > 0)) return { as: await model(before), state: 'failed', reason: 'they are dead' };
      if (same(who, before)) return { as: await model(who), state: 'verified' };
      // From one stranger to the next the way back stays the same.
      const last = await tagged(TAKEN);
      if (!last || !same(last, before)) { await was?.untag(SELF); await before.tag(SELF); }
      const ok = await change(who);
      if (ok) { await last?.untag(TAKEN); await who.tag(TAKEN); }
      return { as: await model(ok ? who : before), state: ok ? 'verified' : 'failed', ...(ok ? {} : { reason: 'the game kept the player who they were: a mission, a cutscene or a fade can refuse it' }) };
    },
  } } };
}

export const checks = [
  { name: 'the player is somebody else, walks as them and comes back', in: ['game'], changes: true, timeoutS: 60, code: tidy(`const at = await me.pos(), mine = await native.PLAYER_PED_ID(), g = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { at: [at[0] + 4, at[1] + 2, at[2]] });
      try { const a = await me.become(g), p = await g.pos(); await me.press("forward", { seconds: 1.5 }); const q = await g.pos(), walked = Math.hypot(q[0] - p[0], q[1] - p[1]), b = await me.become(null); log(a, walked, b);
        await expect("control went to them, they walked, and it came back", a.state === "verified" && walked > 0.5 && b.back && String((await native.PLAYER_PED_ID()).handle) === String(mine.handle)); return true } finally { await me.become(null) }`) },
  { name: 'nobody, or a thing, is refused', in: ['game'], changes: true, code: 'let n = 0; const p = await me.pos(), c = await spawn.vehicle("bmx", { at: [p[0] + 6, p[1], p[2]], inside: false }); for (const f of [() => me.become(), () => me.become(c)]) try { await f() } catch { n++ } await c.delete(); return n === 2' },
];
