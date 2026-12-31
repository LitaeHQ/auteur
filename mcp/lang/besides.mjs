// What a script did besides what it asked for. The player put into a new car, a gun put away, the car from before gone:
// each used to be a line of its own somewhere, or nothing. Here is the one form: `also`, a list of short sentences, on the
// answer of the script, whether or not the script looks at what its calls returned.
//
// Two sources fill it. A call that does more than it was asked to says so: ctx.also('spawn.vehicle', 'the car made before was
// removed'). And because a call can only say what its author knew of, the player is looked at before and after: where they are,
// what they sit in, what is in their hand, whether they are seen, how whole they are, the clock, and which made things are
// gone. What changed and no call was there to change is said too. (Death, the police and another character come from the
// addon by themselves, as notices.) The others are looked at the same way: the people and vehicles near the player and
// everything Auteur made. Who is hurt or dead now, sits somewhere else, or was pushed away, and was not named by a call that
// is there for it, is told at the end.
import { buildCalls, readCalls } from '../natives.mjs';

const LOOK = [
  { name: 'PLAYER_PED_ID', args: [] }, { name: 'GET_ENTITY_COORDS', args: ['$1', false] },
  { name: 'GET_ENTITY_SPEED', args: ['$1'] }, { name: 'GET_ENTITY_HEALTH', args: ['$1'] }, { name: 'IS_ENTITY_VISIBLE', args: ['$1'] }, { name: '_IS_ENTITY_FROZEN', args: ['$1'] },
  { name: '_GET_PED_CURRENT_HELD_WEAPON', args: ['$1'] }, { name: 'GET_CLOCK_HOURS', args: [] }, { name: 'GET_CLOCK_MINUTES', args: [] },
  { name: 'GET_VEHICLE_PED_IS_USING', args: ['$1', false] }, { name: 'GET_ENTITY_MODEL', args: ['$10'] },
], CAR = 9;  // on foot the list ends there
// Calls that move the whole world to another state: everything about the player may change, and that is what they are for.
const WHOLE = /^(?:story|mission|scene|routines|recovery|intent|native|scripts|mem|hooks|ext)\b|^game\.(?:restore|every|when|stopJob|adapt)|^me\.(?:become|switchTo|press)$/;
// Which calls are there to change what. A call on the player themselves (me.x) may move them; the rest is by name.
const ASKED = {
  seat: /^me\.(?:goto|enter|leave|getIn|getOut|fly|drive)$|^journey|\bput$|^prefab\.car$/,
  place: /^me\.|^journey|^world\.(?:explode|water)|\bpush$|\bput$|\b(?:setPos|move|drive|fly|race|throw|carry|pedals)$/,
  health: /^me\.(?:heal|setHealth)$/,
  seen: /^me\.(?:appearance|hide|show)|\bappearance$/,
  frozen: /\b(?:freeze|hold|release)$/,
  hand: /^me\.(?:give|putAway|equip|shoot|aim|throw|hand)|\b(?:ammo|endless)$/,
  clock: /^cue\b|^game\.(?:setClock|clock|daySpeed|advance)|^lighting|\blook$/,
  gone: /delete|clear|undo|remove|release|stop|letGo|cleanup|reset|dismiss|\bcut$/i,
};
// The same for the others: calls that are there to do this to whoever they are called on or were given.
const TO_OTHERS = {
  health: /\b(?:fight|shoot|heal|setHealth|kill|damage|explode|burn|ignite|hurt|ragdoll|fall|push|throw|repair|wreck|smash|dent|burst|damageAt|crash)\w*$|^fx\b/i,
  seat: /\b(?:put|getIn|getOut|enter|leave|drive|fly|seat|warp\w*|board|goTo|follow|flee|fight|attachTo|sitOn|setPos|teleport|goto|chase|escort)$|^(?:journey|traffic|film|timeline|play|anim|handy)\b/,
};
// The handles of what a call was called on or given, however deep in its options.
const naming = (v, into, deep = 0) => {
  if (typeof v === 'string') into.add(v);
  else if (v && typeof v === 'object' && deep < 4) {
    if (typeof v.handle === 'string') into.add(v.handle);
    else for (const x of Array.isArray(v) || v instanceof Set ? v : Array.isArray(v.members) ? v.members : Object.values(v)) naming(x, into, deep + 1);
  }
  return into;
};
const some = (list, n = 3) => list.slice(0, n).join(', ') + (list.length > n ? ` and ${list.length - n} more` : '');
// What the script itself asked for with an option, or by naming the player.
const given = (args, me) => [...(args.some(a => a && typeof a === 'object' && !Array.isArray(a) && ('inside' in a || 'seat' in a)) ? ['seat'] : []), ...(me ? ['place'] : [])];
const id = r => (r && typeof r === 'object' ? r.handle ?? null : r || null), minutes = l => l.hour * 60 + l.minute;
// Members of an entity that only tell something: nothing has to be looked at after them.
const READS = /^(?!spawn\.).*\.(?:handle|exists|pos|heading|speed|model|name|health|info|inspect|distance|state|status|doing|vehicle|seat|isPlayer|looks|body|metaped|scenarioState|attachments|resolve|occupants|bone\w*|spot|box|list|find|get|read|materials|ammo|driver|passengers|where|ground)$/;
const TELLS = /^(?:facts|wiki|cond|until|sleep|log|check|expect|help|find|shot|cam|capture|vision|spatial|picture|state|files?|setup|trace|hud|sound|radio|wardrobe|looks|metaped|materials|entity|group)\b|^(?:me|world)\.(?:lookingAt|spot|lastVehicle|scan|raycast|surfaces|path|footing|street|peds|vehicles|doors|interior|pools|sides|venues|activity|select)$|^game\.(?:status|clock|weather|hud|notify|job|jobs|capabilities|readiness|plan|snapshot)$|^anim\.(?!sequence|scene|pair)|^spawn\.recent$/;
export const reads = key => READS.test(key) || TELLS.test(key);
const apart = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export class Besides {
  // names: { model(hash), weapon(hash) } -> a name or nothing.
  constructor(engine, sess, names) { Object.assign(this, { engine, sess, names, before: null, first: null, calls: new Map(), all: new Set(), flying: null, named: new Map(), made: null, others: new Map(), said: [], told: new Set() }); }
  // Only what a real addon answers: a hello without a build is a test's stand-in for one.
  get on() { const h = this.engine.bridge.hello; return !!(h?.built && h.multi && !this.sess.offline && !this.sess.lost && this.engine.natives.list.length); }
  say(call, text) {
    const line = `${call ? call + ': ' : ''}${String(text).replace(/\.$/, '')}.`;
    if (this.said.length < 12 && !this.told.has(line)) { this.told.add(line); this.said.push(line); }
  }
  async #look() {
    const { steps, plan } = this.plan ??= (() => { const b = buildCalls(this.engine.natives, LOOK); b.steps[b.plan[CAR].step].stop_if_null = true; return b; })();
    const at = Date.now(), got = await this.engine.bridge.request('batch', { steps }, { timeout: 4000 });
    const r = readCalls(got.stopped_null ? plan.slice(0, CAR + 1) : plan, got.results).map(x => x.result), pos = r[1]?.x !== undefined ? [r[1].x, r[1].y, r[1].z] : r[1];
    if (!id(r[0]) || !Array.isArray(pos)) return null;
    return { at, who: id(r[0]), car: id(r[9]), model: r[10], pos, speed: Number(r[2]) || 0, health: Number(r[3]) || 0, seen: !!r[4], frozen: !!r[5], hand: Number(r[6]) || 0, hour: Number(r[7]), minute: Number(r[8]) };
  }
  #hurt(by, was, now) { if (now.health < was.health - 1 && now.health > 0) this.say(by, `the player is hurt: health ${was.health} -> ${now.health}`); }
  // Everybody the script may touch without a word of it: what Auteur made, and the people and vehicles near the player.
  async #around(params) {
    // Not seen in the game yet, only in the simulator: off until a game turn has shown it (AUTEUR_OTHERS=1 turns it on). Without
    // it only what was made and is gone is told: entity.find says nothing of health, seats or speed.
    const r = process.env.AUTEUR_OTHERS === '1' ? await this.engine.bridge.request('entity.around', params, { timeout: 4000 })
      : await this.engine.bridge.request('entity.find', { owner: 'auteur', sort: 'newest', limit: 200 }, { timeout: 4000 });
    return new Map((r?.value?.entities ?? []).map(e => [e.handle, e]));
  }
  #called(e) { return e.name ? `"${e.name}"` : `${this.names.model(e.model) ?? e.kind} (${e.id ?? e.handle})`; }
  // What was made since is looked at too, once it is there: a script makes people and then does something near them.
  #know(now) { for (const [h, e] of now) if (!this.others.has(h)) this.others.set(h, e); }
  // Before the first call that may change something. Nobody waits for it: the game answers in the order it was asked.
  begin() {
    if (this.first || !this.on) return;
    this.first = Promise.all([this.#look(), this.#around({ radius: 40 })]).then(([look, all]) => { this.before = look; this.#know(all); this.made = [...all.values()].filter(e => e.id); }).catch(() => { this.before = null; });
  }
  // After each of them. Looks that would lie one behind the other become one, for all the calls since.
  after(call, args = [], me = false, self = null) {
    if (!this.first) return;
    const who = naming([self, args], new Set());
    for (const h of who) this.named.set(h, (this.named.get(h) ?? new Set()).add(call));
    this.calls.set(call, new Set([...(this.calls.get(call) ?? []), ...given(args, me)])); this.all.add(call);
    if (WHOLE.test(call)) return;  // looked at with the next call: what these change is what they are for
    this.flying ??= (async () => { while (this.calls.size) await this.#round(); })().finally(() => { this.flying = null; });
  }
  async #round() {
    const meant = this.calls, calls = [...meant.keys()]; this.calls = new Map();
    await this.first;
    if (!this.before || !this.on) return;
    const now = await this.#look().catch(() => null), was = this.before;
    if (process.env.AUTEUR_OTHERS === '1' && calls.some(c => /^(?:spawn|prefab)\b/.test(c))) this.#know(await this.#around({ radius: 0 }).catch(() => new Map()));
    if (!now) return;
    this.before = now;
    if (now.who !== was.who) return;  // another character: the addon says so
    if (calls.some(c => WHOLE.test(c))) return;
    const by = calls.slice(0, 3).join(', '), asked = k => calls.some(c => ASKED[k].test(c) || meant.get(c).has(k)), say = text => this.say(by, text);
    const car = l => `${this.names.model(l.model) ?? 'a vehicle'} (${l.car})`;
    if (now.car !== was.car && !asked('seat')) say(now.car ? `the player sits in ${car(now)} now${was.car ? `, before it was ${car(was)}` : ', and was on foot'}` : `the player is out of ${car(was)}`);
    const far = apart(now.pos, was.pos), could = (Math.max(was.speed, now.speed) + 4) * ((now.at - was.at) / 1000 + 0.3) * 1.3 + 2;
    if (far > could && now.car === was.car && !asked('place')) say(`the player is ${Math.round(far)} m from where they were, at [${now.pos.map(v => Math.round(v * 10) / 10).join(', ')}]`);
    if (!asked('health')) this.#hurt(by, was, now);
    if (now.seen !== was.seen && !asked('seen')) say(now.seen ? 'the player can be seen again' : 'the player is out of sight');
    if (now.frozen !== was.frozen && !asked('frozen')) say(now.frozen ? 'the player is held in place' : 'the player is no longer held in place');
    if (now.hand !== was.hand && now.car === was.car && !asked('hand')) say(`in the player's hand is ${this.names.weapon(now.hand) ?? 'another weapon'} now, before it was ${this.names.weapon(was.hand) ?? 'another'}`);
    // The clock goes on by itself, about a minute in two seconds: only a jump counts.
    const ran = (minutes(now) - minutes(was) + 1440) % 1440, own = (now.at - was.at) / 1000;
    if (ran > own * 3 + 20 && ran < 1440 - 5 && !asked('clock')) say(`the clock went from ${[was.hour, was.minute].map(n => String(n).padStart(2, '0')).join(':')} to ${[now.hour, now.minute].map(n => String(n).padStart(2, '0')).join(':')}`);
  }
  // What happened to the others and no call was there to do to them. A stranger lives a life of their own: of them only what
  // people do not do by themselves is told.
  #others(now) {
    const dead = [], hurt = [], out = [], into = [], moved = [], seats = new Set([this.before?.car]);
    for (const l of [this.others, now]) for (const e of l.values()) if (e.car) seats.add(e.car);
    for (const [h, was] of this.others) {
      const e = now.get(h);
      if (!e || e.model !== was.model) continue;  // gone is told apart; a stranger far away is taken out by the game
      const calls = [...(this.named.get(h) ?? []), ...(was.name ? this.named.get(was.name) ?? [] : []), ...(was.id ? this.named.get(was.id) ?? [] : [])], asked = k => calls.some(c => TO_OTHERS[k].test(c));
      const who = this.#called(was), least = was.kind === 'ped' ? 1 : 10;
      if (this.said.some(t => t.includes(was.id ?? h))) continue;
      if (was.kind !== 'object' && was.health > 0 && !asked('health')) {
        if (e.health <= 0) dead.push(who); else if (e.health < was.health - least) hurt.push(`${who} ${was.health} -> ${e.health}`);
      }
      if (was.kind === 'ped' && e.car !== was.car && !asked('seat')) {
        if (was.car) out.push(who); else if (was.id) into.push(who);
      }
      // People walk and a car with somebody in it drives; a thing that stood still does not go anywhere by itself.
      if (was.id && was.kind !== 'ped' && !calls.length && !seats.has(h) && was.speed < 0.1 && was.pos && e.pos && apart(was.pos, e.pos) > 1) moved.push(`${who} ${Math.round(apart(was.pos, e.pos))} m`);
    }
    if (dead.length) this.say('', `dead or wrecked since the script began: ${some(dead)}`);
    if (hurt.length) this.say('', `hurt or damaged since the script began: ${some(hurt)}`);
    if (out.length) this.say('', `no longer in the vehicle they sat in: ${some(out)}`);
    if (into.length) this.say('', `sits in another vehicle now: ${some(into)}`);
    if (moved.length) this.say('', `moved from where it stood: ${some(moved)}`);
  }
  // At the end of the script: what is still on its way, and what was made before and is gone.
  async end() {
    if (!this.first) return this.said;
    try {
      await Promise.race([(async () => { await this.first; while (this.flying) await this.flying; })(), new Promise(r => setTimeout(r, 4000).unref?.())]);
      // Harm often comes a moment after the call: a fire, a fall, somebody who shoots back. One more look, unless it was just done.
      const was = this.before, any = re => [...this.all].some(c => re.test(c));
      if (this.on && was && this.all.size && Date.now() - was.at > 250 && !any(WHOLE) && !any(ASKED.health)) {
        const now = await this.#look();
        if (now && now.who === was.who) this.#hurt('', was, now);
      }
      if (this.on && this.others.size && !any(WHOLE)) {
        const now = await this.#around({ radius: 0, entities: [...this.others.values()].filter(e => !e.id).map(e => e.handle) });
        // The list holds 200: with more, one that is missing may only be further down.
        if (this.made.length < 200 && !any(ASKED.gone)) for (const e of this.made) if (!now.has(e.handle) && !this.said.some(t => t.includes(e.id))) this.say('', `${this.#called(e)}, made before, is no longer there`);
        this.#others(now);
      }
    } catch { /* the game went away: the script's own answer says so */ }
    return this.said;
  }
}
