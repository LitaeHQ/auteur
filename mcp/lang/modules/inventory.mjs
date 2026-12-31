// Weapons that are given to any ped and read back, ammo that is told, and ped tasks that answer what the game shows.
//
// me.give used to promise "full ammo" and never read it; ped.hold and ped.behavior answered "verified" after sending
// natives. Here every call returns what the addon read back from the game: ammo before and after with the maximum the
// game reported (or "unknown"), the current weapon after the equip settled, and for the ped tasks which promises were
// confirmed and which this build cannot read. A lost game is thrown as what it is (GameLostError), never as "could
// not be given".

import { onOff } from '../onoff.mjs';
const GIVE_RETURNS = '{ weapon, hash, kind, carried, has, equipped, current, alreadyCarried, seated, swapped, ammo: { type, before, after, max | "unknown", set?, filled, skipped?, note? }, drawnLateMs?, state, unconfirmed?, task?, settle?, inventory?: { removed, removedStillOwned, added, settledBy }, swappedOut?: [names], swappedOutKept?: [names], phases: [{ phase, ms }], phase }';
const GIVE_SUMMARY =
  'Every field is read from the game, not repeated from the request. The engine gives the weapon through the game\'s own inventory (one grant per ped at a time: a second grant to the same ped waits until the first has landed and its equip has settled), then sets the ammo to the maximum the game reports and reads the count back, then equips it and waits until the game shows it in hand. ' +
  'carried: on the body (the weapon wheel); has: the ped\'s at all (also in the inventory). equipped/current: the weapon in hand per GET_CURRENT_PED_WEAPON. ' +
  'ammo.before/after: the count by ammo type (GET_PED_AMMO_BY_TYPE) before and after; ammo.max: what GET_MAX_AMMO reported, or "unknown" (then a large count was written, ammo.set says which, and ammo.after says what the game kept). ammo.skipped says why nothing was written (melee weapons have no ammo type; "already full"). ' +
  'state: "verified" when carried, ammo and equip all read back as asked. "partial" with unconfirmed naming what did not. Throws when the weapon did not arrive, with the game\'s reason. When the body\'s places for that kind are full, fit "auto" swaps one of that kind off the body (swapped: true; swappedOut names what was taken off; swappedOutKept those still in the ped\'s inventory); fit "keep" never replaces, "store" puts it in the inventory only. Seated in a vehicle (seated: true) a long gun is carried but not drawn, and no swap is tried: a grant into full places then fails, saying so. After a swap the call waits until the game has taken the replaced weapon off the body and the carried set holds still (inventory.removed names it), so the next grant never lands in an unsettled swap. Removing a weapon is not offered: this build removes only by inventory GUID or by carry class, and neither can be aimed at one weapon safely yet.';

export const api = [
  { name: 'me.give',
    knows: [{ name: "no guns indoors", with: ['Ped.give', 'Ped.shoot', 'Ped.aim'], when: "weapon|aim|shoot building|venue|swim -find -teleport -'nearest -'closest",
      say: 'In and around homes, shops and bars, in water and in some vehicles the game lets nobody draw a gun: it is carried and stays out of the hand (the answer is "partial"). Who sits draws no long gun. Read equipped before going on, and play it outdoors when it stays away.' },
      { name: "two long guns", with: ['Ped.give'], when: "weapon*3",
      say: 'A body has room for 2 long guns, 2 handguns, 1 melee weapon and 1 throwable. One more swaps one out, and the game picks which: swappedOut names it, and it stays in the inventory.' }],
    sig: 'me.give(weapon, { equip = true, fillAmmo = true, count = 1, fit = "auto" } = {})', returns: GIVE_RETURNS,
    tags: ['player', 'weapons', 'gun', 'ammo', 'give', 'inventory', 'throwable', 'grenade'], required: ['weapon', 'ammo'],
    summary: 'Give the player a weapon (a name, an alias such as "rpg", "0x5875B5DC", or a record from facts.weapons()). ' + GIVE_SUMMARY,
    example: 'const g = await me.give("sticky bomb"); log(g.ammo.after, "of", g.ammo.max); return g' },
  { name: 'Ped.give', sig: 'ped.give(weapon, { equip = true, fillAmmo = true, count = 1, fit = "auto" } = {})', returns: GIVE_RETURNS,
    tags: ['ped', 'npc', 'weapons', 'gun', 'ammo', 'give', 'arm', 'bodyguard'], required: ['weapon', 'ammo'], changes: 'inventory',
    summary: 'Give any ped a weapon, exactly like me.give (same fields, same rules). ' + GIVE_SUMMARY,
    example: 'const guard = await spawn.bodyguard(); return await guard.give("Klose K17")' },
  { name: 'Ped.ammo', sig: 'ped.ammo(weapon = the one in the hand)', returns: '{ weapon, kind, type, count, max | "unknown", carried, has, equipped, current, state }',
    tags: ['ped', 'player', 'weapons', 'ammo', 'inventory', 'read'], required: ['weapon'],
    summary: 'Read a ped\'s ammo for a weapon from the game in one frame: count is GET_PED_AMMO_BY_TYPE for the weapon\'s ammo type (shared by every weapon of that type), max is GET_MAX_AMMO or "unknown"; carried / has / equipped / current as in me.give. A melee weapon has no ammo type (no count; note says so). me.ammo(weapon) is the player.',
    example: 'await me.give("Klose K17"); return await me.ammo()' },
  { name: 'Ped.hold', sig: 'ped.hold({ freeze = true, resistKnockdown = true, waitMs = 500 } = {})', returns: '{ ok, state, value: { asked, observed }, verification: { confirmed, unconfirmed: [{ what, why }] } }',
    tags: ['ped', 'hold', 'calm', 'freeze', 'task'], changes: 'tasks',
    summary: 'Make a ped stay exactly here and stay calm: blocks ambient reactions, keeps its task, stands still, resists knockdown and (freeze) freezes in place. Read back one frame or more later: eventsBlocked, frozen, still, keepTask and resistKnockdown are all read from the game; what does not read as asked is named in unconfirmed. ped.release() undoes it and reads back unfrozen and eventsUnblocked.',
    example: 'const ped = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00"); const r = await ped.hold(); log(r.state, r.verification.unconfirmed); return r.value.observed' },
  { name: 'Ped.behavior', sig: 'ped.behavior({ ability?: number | name, movement?: number | name, range?: number | name, targetLoss?: number | name })', returns: '{ ok, state, value: { applied, asked: { range: { number, word } }, observed }, verification: { confirmed, unconfirmed } }',
    tags: ['ped', 'combat', 'ai', 'task'], changes: 'tasks',
    summary: 'Set a ped\'s combat style, with the game\'s own words or their numbers. ability: 0 "poor", 1 "average", 2 "professional". movement: 0 "stationary", 1 "defensive", 2 "will advance", 3 "will retreat". range: 0 "near", 1 "medium", 2 "far", 3 "very far". targetLoss: 0 "exit task", 1 "never lose target", 2 "search for target". Anything else is refused. All four are read back from the game; ped.settings() reads ability, range and targetLoss as numbers at any time.',
    example: 'const guard = await spawn.bodyguard(); return await guard.behavior({ movement: "will advance", range: "medium" })' },
  { name: 'Ped.calm',
    knows: [{ name: "shots scare", with: ['Ped.hold', 'world.explode', 'world.fire', 'Ped.shoot', 'Ped.fight'], when: "explode|shoot|burn|attack person|crowd 'keep|'stay|'calm|'ignore|'react|'flinch|'nothing; explode|shoot flee not",
      say: 'Shots, blasts, fire and fights startle everybody near: they run, cower or fight back and drop what they were doing. Who has to go on with it is told before it begins: ped.calm(), spawn.ped(..., { hold: true }) or group.hold().' }],
    sig: 'ped.calm({ freeze = false, clearTasks?: true } = {})', returns: '{ ok, state, value: { applied, wasFleeing, tasksCleared, observed }, verification }',
    tags: ['ped', 'calm', 'flee', 'panic', 'task'], changes: 'tasks',
    summary: 'Keep an AI ped from fleeing or panicking (not the player). Read back: eventsBlocked and notFleeing (and frozen with freeze); keepTask and the flee attributes too; what does not read as asked is named in unconfirmed. A ped already fleeing has its tasks cleared unless clearTasks: false.',
    example: 'const ped = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00"); return await ped.calm()' },
  { name: 'Ped.stop', sig: 'ped.stop({ immediate = false, waitMs = 1000 } = {})', returns: '{ ok, state, value: { observed: { still } }, verification }',
    tags: ['ped', 'task', 'stop'], changes: 'tasks',
    summary: 'Clear a ped\'s tasks and read back that it stands still (IS_PED_STILL, or slower than 0.3 m/s) within waitMs. immediate: true also breaks off what it is doing at once (and takes it out of a vehicle).',
    example: 'const ped = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00"); await ped.wander(); return await ped.stop({ waitMs: 3000 })' },
];

const BARE_HANDS = '0x5595784F';  // what the game calls the weapon in an empty hand

export function install(ctx) {
  const { E, s, req, handleOf, GtaError, GameError, files, calls, sleep } = ctx;

  // A lost game is its own outcome: whether the grant took effect is unknown. Never folded into "could not be given".
  // GameLostError (mcp/bridge.mjs) is recognised by its outcome field: importing the bridge here would fix its pipe
  // name before a simulator session sets it.
  const passLost = e => { if ((e && e.outcome === 'unknown') || (e instanceof GameError && s.lost)) throw e; };

  // A weapon hash ("0x...") as the name the knowledge base gives it.
  const nameOf = h => { const n = parseInt(h, 16) >>> 0; const w = files.weaponList().find(x => x.hash === n); return w ? w.name : h; };

  async function weaponId(weapon) {
    // A word that is no weapon would go to the game as it is, and come back as "could not be given". The game's own names pass.
    const rec = await E.resolve('weapon', weapon).catch(e => { if (typeof weapon === 'string' && !/^(?:0x|\w*_)/i.test(weapon.trim()) && files.weaponList().length) throw e; return null; });
    const idStr = rec ? String(rec.hash || rec.id || '') : (typeof weapon === 'string' ? weapon.trim() : '');
    let id = null;
    if (/^0x[0-9a-f]{1,8}$/i.test(idStr)) id = parseInt(idStr, 16);
    else if (/0x([0-9A-Fa-f]{8})/.exec((rec && rec.desc) || '')) id = parseInt(RegExp.$1, 16);
    else if (typeof weapon === 'number') id = weapon >>> 0;
    const name = (rec && rec.name) || String(weapon);
    const alternatives = rec && rec.alternatives && rec.alternatives.length ? rec.alternatives : null;
    return { id, name, alternatives, send: id !== null ? '0x' + (id >>> 0).toString(16).toUpperCase().padStart(8, '0') : String(weapon) };
  }

  async function give(ped, who, weapon, { equip = true, fillAmmo = true, count = 1, fit = 'auto' } = {}) {
    if (weapon === undefined || weapon === null) throw new GtaError(`${who}.give takes the name of a weapon, and got ${weapon}. facts.weapons() lists them.`);
    const w = await weaponId(weapon);
    if ((s.h.protocol || 3) < 4) throw new GtaError(`${who}.give("${w.name}"): the weapon could not be given (the addon that is running has no ped.giveWeapon operation).`);
    let r, viaItem = false;
    try {
      // watch: the weapons the addon reads the carried set over, so it can see a swap's removal land and the inventory
      // settle before it answers (a grant sent into an unsettled swap crashed the game, 2026-12-15).
      const watch = files.weaponList().map(x => '0x' + (x.hash >>> 0).toString(16).toUpperCase().padStart(8, '0'));
      const ask = async () => await req('ped.giveWeapon', { ped: await handleOf(ped), weapon: w.send, equip: !!equip, fillAmmo: !!fillAmmo, count, fit, watch }, { timeout: 45000 });
      r = await ask();
      // At times the game finishes the give task and adds nothing. ViceHook's own give goes another way (the one of the
      // game's weapon cheats); what it brings is then equipped and filled by asking once more.
      if (r && !r.ok && r.state === 'failed' && r.verification?.phase === 'land' && !r.value?.seated) {
        const other = await req('item', { entity: await handleOf(ped), item: w.send, give: 1 }, { timeout: 14000 }).catch(() => null);
        if (other?.ok) { r = await ask(); viaItem = true; }
        else if (other) r.reason = `${r.reason}; ViceHook's own give did not bring it either (${other.reason || other.state})`;
      }
    } catch (e) {
      passLost(e);
      throw new GtaError(`${who}.give("${w.name}"): the weapon could not be given (${e.message}).`);
    }
    const v = (r && r.value) || {};
    const phase = r && r.verification && r.verification.phase;
    if (!r || r.state === 'unsupported' || r.state === 'unavailable') {
      throw new GtaError(`${who}.give("${w.name}"): the weapon could not be given (${(r && r.reason) || 'no answer'}).`);
    }
    if (!r.ok) {
      if (phase === 'land' && who === 'me' && !v.seated) r.reason = `${r.reason}. Where the game allows no weapons (bars, shops, homes and their surroundings) it adds none and lets none be drawn: try it in the open`;
      // How it went is for who looks for the cause: in the log, so that the error itself stays short enough to read.
      if (v.task || v.phases) s.logs.push(`${who}.give("${w.name}"):${v.task ? ` gives sent ${v.task.issued}, last fit ${v.task.fit}${v.task.status !== undefined ? `, last task status ${v.task.status}` : ''};` : ''}${v.phases ? ` phases (ms) ${v.phases.map(x => x.phase + ' ' + x.ms).join(', ')}` : ''}`);
      throw new GtaError(`${who}.give("${w.name}") ${r.state} in phase "${phase || '?'}": ${r.reason || r.state}${r.warnings && r.warnings.length ? ' (' + r.warnings.join('; ') + ')' : ''}`);
    }
    const out = {
      weapon: w.name, hash: v.weapon, kind: v.kind, carried: !!v.carried, has: !!v.has, equipped: !!v.equipped, current: v.current,
      alreadyCarried: !!v.alreadyCarried, seated: !!v.seated, swapped: !!v.swapped, ammo: v.ammo || { skipped: 'the addon reported no ammo' }, state: r.state, phase,
      ...(v.task ? { task: v.task } : {}), ...(v.settle ? { settle: v.settle } : {}), ...(v.inventory ? { inventory: v.inventory } : {}), elapsedMs: v.elapsedMs,
      ...(v.phases ? { phases: v.phases } : {}),
      ...(v.inventory && v.inventory.removed && v.inventory.removed.length ? { swappedOut: v.inventory.removed.map(h => nameOf(h)), swappedOutKept: (v.inventory.removedStillOwned || []).map(h => nameOf(h)) } : {}), ...(v.equipRequests ? { equipRequests: v.equipRequests } : {}),
    };
    if (out.swappedOut) ctx.also?.(`${who}.give`, `${out.swappedOut.join(', ')} left the weapon wheel to make room${out.swappedOutKept?.length ? ', and is still owned' : ''}`);
    if (r.verification && r.verification.unconfirmed) out.unconfirmed = r.verification.unconfirmed;
    if (r.warnings && r.warnings.length) out.warnings = r.warnings;
    if (viaItem) out.givenBy = 'ViceHook\'s give, after the game\'s give task added nothing';
    if (equip) await drawnLate(ped, out);
    if (w.alternatives) out.picked = `took "${w.name}"; the name also matched: ${w.alternatives.join(', ')}`;
    return out;
  }

  // At some moments the game answers no request to draw, for everybody at once, and draws the gun by itself a moment
  // later (six of six people, 0.1 s after the call had given up). So a gun that is carried and was not drawn is waited for.
  async function drawnLate(ped, out) {
    if (out.state !== 'partial' || out.equipped || !out.carried || out.seated || (out.unconfirmed || []).length !== 1 || !/ignored \d+ equip requests/.test(out.unconfirmed[0]) || /interior/.test(out.unconfirmed[0])) return;
    const handle = await handleOf(ped), t0 = Date.now();
    for (let there = 0; Date.now() - t0 < 1500; await sleep(40)) {
      const [[object], is] = await Promise.all([calls([{ name: 'GET_CURRENT_PED_WEAPON_ENTITY_INDEX', args: [ped, 0] }]), req('ped.ammo', { ped: handle, weapon: out.hash })]);
      there = (object || out.kind === 'throwable') && is?.value?.equipped ? there + 1 : 0;
      if (there < 4) continue;
      Object.assign(out, { equipped: true, current: is.value.current, state: 'verified', drawnLateMs: Date.now() - t0 }); delete out.unconfirmed;
      return;
    }
  }

  async function ammo(ped, who, weapon) {
    let r;
    if (weapon === undefined || weapon === null) {
      // The one in the hand.
      r = await req('ped.ammo', { ped: await handleOf(ped), weapon: BARE_HANDS });
      weapon = r?.value?.current;
      if (!weapon || Number(weapon) === Number(BARE_HANDS)) return { weapon: null, name: 'nothing', count: 0, carried: false, has: false, equipped: false, current: weapon ?? null, note: `nothing in the hand; ${who}.ammo("a weapon") asks about one they carry`, state: r?.state ?? 'failed' };
    }
    const w = await weaponId(weapon);
    try { r = await req('ped.ammo', { ped: await handleOf(ped), weapon: w.send }); }
    catch (e) { passLost(e); throw new GtaError(`${who}.ammo("${w.name}"): ${e.message}`); }
    if (!r || !r.ok) throw new GtaError(`${who}.ammo("${w.name}"): ${(r && (r.reason || r.state)) || 'no answer'}`);
    return { ...r.value, name: /^0x/i.test(w.name) ? nameOf(w.name) : w.name, state: r.state };
  }

  // The task ops read back one frame or more later when asked (readback: true); the envelope is returned as it was.
  const task = async (op, ped, params, timeout = 15000) => {
    try { return await req(op, { ped: await handleOf(ped), ...params, readback: true }, { timeout }); }
    catch (e) { passLost(e); throw e; }
  };

  return {
    into: {
      Player: {
        async give(weapon, opts) { return await give(this, 'me', weapon, opts); },
        async ammo(weapon) { return await ammo(this, 'me', weapon); },
      },
      Ped: {
        async give(weapon, opts) { return await give(this, 'ped', weapon, opts); },
        async ammo(weapon) { return await ammo(this, 'ped', weapon); },
        async hold(opts = {}) { for (const k of ['freeze', 'resistKnockdown']) if (opts[k] !== undefined) opts = { ...opts, [k]: onOff(opts[k], `ped.hold: ${k}`, GtaError) }; return await task('ped.hold', this, opts); },
        async release(opts = {}) { return await task('ped.release', this, opts); },
        async behavior(style = {}) { return await task('ped.behavior', this, style); },
        async calm(opts = {}) { for (const k of ['freeze', 'clearTasks']) if (opts[k] !== undefined) opts = { ...opts, [k]: onOff(opts[k], `ped.calm: ${k}`, GtaError) }; return await task('ped.calm', this, opts); },
        async stop({ immediate = false, waitMs } = {}) { return await task('ped.stop', this, { immediate, ...(waitMs !== undefined ? { waitMs } : {}) }); },
      },
    },
  };
}

// ---- checks ------------------------------------------------------------------------------------------------------
// In the simulator the player starts with a Klose K17 (40 of 100), Sticky Bombs (2 of 5), a Combat Knife and Flash
// Grenades whose maximum the game "does not report" (tools/sim/ext/w2.inc). The grant itself cannot run there.
const SIM_PISTOL = '"0x5875B5DC"', SIM_STICKY = '"0x25EAE03C"', SIM_KNIFE = '"0x4969611C"', SIM_FLASH = '"0x82ACE2D4"', SIM_RIFLE = '"0xD20C3144"';
const ammoIndependent = 'const ind = async (h, type) => { const a = await me.ammo(h); const n = await native.GET_PED_AMMO_BY_TYPE(me, parseInt(type, 16)); return { a, n } };';

// In the game: one grant per check, each logged before it is sent, so a crash names the grant that was in flight
// (and the addon's marker names its phase). Each asserts the reported ammo against an independent read.
const liveGrant = (label, weapon, extra = '') => `${ammoIndependent}
log("grant: ${label}", ${weapon});
const g = await me.give(${weapon});
log("answered", g.state, "phase", g.phase, "task", JSON.stringify(g.task || null), "settle", JSON.stringify(g.settle || null), "ammo", JSON.stringify(g.ammo));
const { a, n } = g.ammo.type ? await ind(${weapon}, g.ammo.type) : { a: await me.ammo(${weapon}), n: null };
log("independent", a.count, n, "current", a.current);
${extra}
return g.carried && g.has && (!g.ammo.type || (g.ammo.after === a.count && a.count === n)) && g.equipped === a.equipped && g.current === a.current`;

export const checks = [
  { name: 'game: ammo without a name is about the weapon in the hand', in: ['game'], changes: true,
    code: `const [x, y, z] = await me.pos(), p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00", { at: [x + 3, y, z] }); try { const none = await p.ammo(), g = await p.give("pistol"); await sleep(600); const some = await p.ammo(), same = await p.ammo("pistol"); log(none, some, same); return none.weapon === null && none.count === 0 && none.state === "verified" && some.weapon === g.hash && some.count === same.count && some.count > 0 && some.equipped; } finally { await p.delete(); }` },
  { name: 'a carried gun: ammo told, equipped read from the game', in: ['sim'], changes: true,
    code: `${ammoIndependent} const g = await me.give(${SIM_PISTOL}); const { a, n } = await ind(${SIM_PISTOL}, g.ammo.type); log(g.state, JSON.stringify(g.ammo), JSON.stringify(g.settle)); return g.state === "verified" && g.alreadyCarried && g.ammo.before === 40 && g.ammo.after === 100 && g.ammo.max === 100 && g.ammo.filled && a.count === 100 && n === 100 && g.equipped && g.current === "0x5875B5DC" && a.equipped && g.settle.by === "current-weapon+weapon-object"` },
  { name: 'a carried throwable: ammo and equip without a weapon object', in: ['sim'], changes: true,
    code: `${ammoIndependent} const g = await me.give(${SIM_STICKY}); const { a, n } = await ind(${SIM_STICKY}, g.ammo.type); log(g.kind, JSON.stringify(g.ammo), JSON.stringify(g.settle)); return g.state === "verified" && g.kind === "throwable" && g.ammo.after === 5 && a.count === 5 && n === 5 && g.equipped && g.settle.by === "current-weapon"` },
  { name: 'a melee weapon says it has no ammo', in: ['sim'], changes: true,
    code: `const g = await me.give(${SIM_KNIFE}); log(JSON.stringify(g.ammo)); return g.state === "verified" && g.kind === "melee" && /no ammo type/.test(g.ammo.skipped) && g.ammo.filled === false && g.equipped` },
  { name: 'an unknown maximum is said, with what was written and kept', in: ['sim'], changes: true,
    code: `${ammoIndependent} const g = await me.give(${SIM_FLASH}); const { a } = await ind(${SIM_FLASH}, g.ammo.type); log(g.state, JSON.stringify(g.ammo), JSON.stringify(g.unconfirmed)); return g.ammo.max === "unknown" && g.ammo.set === 9999 && g.ammo.after === 10 && a.count === 10 && /9999/.test(g.ammo.note) && g.state === "partial" && g.unconfirmed.some(u => /ammo/.test(u))` },
  { name: 'fillAmmo false leaves the count and says so', in: ['sim'], changes: true,
    code: `const before = (await me.ammo(${SIM_PISTOL})).count; await native.SET_PED_AMMO_BY_TYPE(me, parseInt((await me.ammo(${SIM_PISTOL})).type, 16), 12, 0); const g = await me.give(${SIM_PISTOL}, { fillAmmo: false }); log(before, JSON.stringify(g.ammo)); return /not asked/.test(g.ammo.skipped) && g.ammo.before === 12 && g.ammo.after === 12 && (await me.ammo(${SIM_PISTOL})).count === 12` },
  { name: 'two grants to one ped at once run one after the other', in: ['sim'], changes: true,
    code: `const [x, y] = await Promise.all([me.give(${SIM_PISTOL}), me.give(${SIM_STICKY})]); const cur = (await me.ammo(${SIM_STICKY})).current; log(x.elapsedMs, y.elapsedMs, JSON.stringify(y.warnings)); return x.state === "verified" && y.state === "verified" && (y.warnings || []).some(w => /waited/.test(w)) && cur === "0x25EAE03C"` },
  { name: 'a grant that cannot be made says why, not that it worked', in: ['sim'], changes: true,
    code: `try { await me.give("0x12345678"); return "it claimed a grant" } catch (e) { log(e.message); return /could not be given|no weapon|is not a weapon/.test(e.message) && (await me.ammo("0x12345678").catch(() => null))?.carried !== true }` },
  { name: 'another ped: ammo read for a weapon it lacks, and there once it was given', in: ['sim'], changes: true,
    code: `const p = await spawn.ped("cs_mandy"); try { const a = await p.ammo(${SIM_PISTOL}), g = await p.give(${SIM_PISTOL}), b = await p.ammo(${SIM_PISTOL}); log(JSON.stringify([a, g.state, b])); return a.carried === false && a.has === false && a.equipped === false && a.kind === "gun" && g.carried === true && b.carried === true && b.count > 0 } finally { await p.delete(); }` },
  { name: 'Ped.give on a ped reference (the player, typed as a Ped) fills a carried weapon', in: ['sim'], changes: true,
    code: `const p = await entity(await me.ref()); const g = await p.give(${SIM_PISTOL}); log(p.constructor.name, g.state, JSON.stringify(g.ammo)); return p.constructor.name === "Ped" && g.alreadyCarried && g.carried && g.ammo.after === 100 && g.state === "verified"` },
  { name: 'seated in a vehicle: a long gun is carried, not drawn, and the answer says why', in: ['sim'], changes: true,
    code: `await me.give(${SIM_KNIFE}); const v = await spawn.vehicle("emerus", { inside: true }); let g, h; try { g = await me.give(${SIM_RIFLE}); h = await me.give(${SIM_PISTOL}); } finally { await me.leave(); await v.delete(); } log(g.state, g.seated, JSON.stringify(g.unconfirmed), "|", h.state, JSON.stringify(h.unconfirmed)); return g.state === "partial" && g.seated && g.carried && !g.equipped && !g.equipRequests && (g.unconfirmed || []).some(u => /seated in a vehicle/.test(u)) && h.state === "partial" && !h.equipped && h.equipRequests === 3 && (h.unconfirmed || []).some(u => /ignored 3 equip requests/.test(u) && /seated/.test(u))` },
  { name: 'on foot again: the long gun is drawn and verified', in: ['sim'], changes: true,
    code: `await me.give(${SIM_KNIFE}); const g = await me.give(${SIM_RIFLE}); log(g.state, g.seated, JSON.stringify(g.settle)); return g.state === "verified" && !g.seated && g.equipped && g.ammo.after === 300` },
  { name: 'ped tasks answer what they read back', in: ['sim'], changes: true,
    code: `const p = await spawn.ped("cs_mandy"); const h = await p.hold(); const b = await p.behavior({ movement: 2, range: 0 }); const b2 = await p.behavior({ ability: 2 }); const rel = await p.release(); const st = await p.stop(); const c = await p.calm(); await p.delete(); log(h.state, JSON.stringify(h.verification.unconfirmed.map(u => u.what)), b.state, b2.state, rel.state, st.state, c.state); return h.state === "verified" && h.value.observed.frozen === true && h.value.observed.eventsBlocked === true && !h.verification.unconfirmed.length && b.state === "verified" && b2.state === "verified" && rel.value.observed.unfrozen === true && st.state === "verified" && c.value.observed.notFleeing === true && c.state === "verified"` },

  // ---- in the game (the coordinator runs these one at a time; each grant is logged before it is sent) ----
  { name: 'game: grant a gun', in: ['game'], changes: true, code: liveGrant('gun', '"0x5875B5DC"') },
  { name: 'game: grant a throwable', in: ['game'], changes: true, code: liveGrant('throwable', '"0x25EAE03C"', 'log("kind", g.kind);') },
  { name: 'game: grant a weapon already carried', in: ['game'], changes: true,
    code: liveGrant('already carried', '"0x5875B5DC"', 'if (!g.alreadyCarried) throw new Error("expected the K17 from the gun check to be carried already");') },
  { name: 'game: two grants in a row to the same ped', in: ['game'], changes: true,
    code: `${ammoIndependent}
log("grant 1 of 2: AdB FRA");
const g1 = await me.give("0xD20C3144");
log("1 answered", g1.state, "phase", g1.phase, JSON.stringify(g1.settle), JSON.stringify(g1.ammo));
log("grant 2 of 2: Klose K17 MCD");
const g2 = await me.give("0x58A6DAA2");
log("2 answered", g2.state, "phase", g2.phase, JSON.stringify(g2.settle), JSON.stringify(g2.ammo));
const r1 = await ind("0xD20C3144", g1.ammo.type), r2 = await ind("0x58A6DAA2", g2.ammo.type);
log("independent", r1.a.count, r1.n, r2.a.count, r2.n);
return g1.has && g2.has && r2.a.count === g2.ammo.after && r2.n === g2.ammo.after && r1.a.count === r1.n && g2.equipped === r2.a.equipped` },
  // The coordinator's reproduction of the third crash (2026-12-15, old addon): three grants in a row, no waits, the
  // second one swapping. The old build died ~3.5 s after the third was sent.
  { name: 'game: three grants in a row, the second swapping (the crash recipe)', in: ['game'], changes: true,
    code: `${ammoIndependent}
const list = [["AdB FRA", "0xD20C3144"], ["AdB M350", "0xD1882243"], ["AdB PD-90", "0x78F78BAD"]]; const out = [];
for (const [name, h] of list) {
  log("grant", out.length + 1, "of 3:", name, h, "at", Date.now());
  const g = await me.give(h);
  log("answered", name, g.state, "phase", g.phase, "swapped", g.swapped, "ms", g.elapsedMs, "inventory", JSON.stringify(g.inventory || null), "settle", JSON.stringify(g.settle || null), "task", JSON.stringify(g.task || null));
  out.push([h, g]);
}
await sleep(5000);
log("alive 5 s after the third grant");
// A later grant may swap an earlier weapon out (only two long guns fit): its ammo is compared only while it is carried.
let ok = true;
for (const [h, g] of out) {
  const r = g.ammo.type ? await ind(h, g.ammo.type) : null;
  log(h, "carried now", r && r.a.carried, "reported", g.ammo.after, "ped.ammo", r && r.a.count, "by type", r && r.n);
  if (r && r.a.carried && !(r.a.count === r.n && r.n === g.ammo.after)) ok = false;
}
const last = out[out.length - 1][1];
return ok && out.every(([, g]) => g.has) && last.carried && (await me.exists())` },
  // Leaves both long-gun and both handgun places full for the next check. When a place is already full the game picks
  // which weapon of that kind the swap replaces (it may be one granted a moment earlier), so each grant is judged by its
  // own answer: on the body when it answered, and a swap names what it took away.
  { name: 'game: fill the body slots (2 long guns, 2 handguns)', in: ['game'], changes: true,
    code: `const list = ["0xD20C3144", "0x5DD5E66D", "0x5875B5DC", "0x58A6DAA2"]; const out = [];
for (const w of list) { log("grant", w); const g = await me.give(w); log("answered", w, g.state, g.phase, "swapped", g.swapped, "out", JSON.stringify(g.swappedOut || []), JSON.stringify(g.ammo)); out.push(g); }
const lastLong = await me.ammo(list[1]), lastHand = await me.ammo(list[3]);
log("still carried: KZ-59", lastLong.carried, "K17 MCD", lastHand.carried);
return out.every(g => g.carried && (!g.swapped || (g.swappedOut || []).length > 0)) && lastLong.carried && lastHand.carried` },
  { name: 'game: two grants in a row with every slot full', in: ['game'], changes: true,
    code: `${ammoIndependent}
log("grant 1 of 2 (full long guns): Kozlov Hind");
const g1 = await me.give("0x01B42DD9");
log("1 answered", g1.state, "phase", g1.phase, "swapped", g1.swapped, JSON.stringify(g1.task), JSON.stringify(g1.settle), JSON.stringify(g1.ammo));
log("grant 2 of 2 (full handguns): Girardi ES9");
const g2 = await me.give("0x362C337E");
log("2 answered", g2.state, "phase", g2.phase, "swapped", g2.swapped, JSON.stringify(g2.task), JSON.stringify(g2.settle), JSON.stringify(g2.ammo));
const r1 = await ind("0x01B42DD9", g1.ammo.type), r2 = await ind("0x362C337E", g2.ammo.type);
log("independent", r1.a.count, r1.n, r1.a.carried, r2.a.count, r2.n, r2.a.carried);
return g1.carried && g2.carried && r1.a.carried && r2.a.carried && r1.n === r1.a.count && r2.n === g2.ammo.after` },
];
