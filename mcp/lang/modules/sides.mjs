// Whose side people are on: the game's relationship groups. They decide who counts as a friend of the player (whose
// bullets pass through friends), who is hostile, and which gangs hate one another.
import { joaatExact } from '../method_names.mjs';

// The game's own groups by the words people use. Read back in game on 2026-12-23: what each feels for the player.
const GROUPS = {
  friend: 'rel_player_ally', ally: 'rel_player_ally', likes: 'rel_player_like', neutral: 'rel_no_relationship', none: 'rel_no_relationship',
  dislikes: 'rel_player_dislike', enemy: 'rel_player_enemy', guard: 'rel_guard', bouncer: 'rel_bouncer', service: 'rel_service', police: 'cop', cop: 'cop',
  'hates everyone': 'rel_hate_all_peds', 'hates everyone but the player': 'rel_hate_all_peds_but_player',
  ...Object.fromEntries(['3am_club', 'cashcity', 'fap', 'final_chapter', 'gravellis', 'guardia', 'kingfishers', 'kolt_and_associates', 'la_polilla_negra', 'm7', 'ptt', 'russianmafia', 'san_4_san']
    .map(g => [g.replace(/_/g, ' '), 'rel_gang_' + g])),
};
const WORDS = ['friend', 'likes', 'neutral', 'dislikes', 'enemy', 'guard', 'bouncer', 'service', 'police', 'hates everyone', 'hates everyone but the player'];
const GANGS = Object.keys(GROUPS).filter(k => GROUPS[k].startsWith('rel_gang_'));
const FEELS = ['none', 'respect', 'like', 'ignore', 'dislike', 'hate'];
const OWN = 'auteur_side_';
const u32 = h => (typeof h === 'number' ? h : Number(BigInt.asUintN(32, BigInt(h)))) >>> 0;
const NAMES = new Map([...new Set(Object.values(GROUPS)), 'player', 'rel_player_cop'].map(g => [joaatExact(g) >>> 0, g]));

export const api = [
  { name: 'Ped.side', sig: 'ped.side(side)  |  ped.side()', returns: '{ side, towardsPlayer, playerTowards, friend, state }', changes: 'ped', subject: ['ped'], required: ['state'],
    tags: ['relationship', 'faction', 'gang', 'friend', 'ally', 'enemy', 'hostile', 'team', 'friendly fire', 'relationship group', 'on my side', 'hates me', 'gang member', 'make them my friend'],
    summary: `Whose side someone is on, or put them on one; read back. side: ${WORDS.map(w => `"${w}"`).join(', ')}, a gang (${GANGS.map(g => `"${g}"`).join(', ')}), or a side made with world.sides. The player's bullets pass through a friend. An enemy does not attack by themselves at once: ped.fight(me) starts it. people.side(side) does a whole group from spawn.peds.`,
    example: 'const p = await spawn.ped("a_m_x_aa_activewear_casual_mixed_mid_00"); return await p.side("friend")' },
  { name: 'world.sides', sig: 'world.sides({ red: peds, blue: peds }, { feeling = "hate", fight = false, player: name } = {})', returns: '{ sides, feeling, between, fighting?, state }', changes: 'peds', subject: ['world'], required: ['state'],
    tags: ['gang war', 'two teams', 'factions', 'rival gangs', 'shootout between', 'make them fight each other', 'battle', 'teams', 'hate each other', 'relationship group', 'squad'],
    summary: `Two to six sides of people, each its own team: they like their own and feel this for the others (${FEELS.slice(1).map(f => `"${f}"`).join(', ')}). Each side: an array of peds or a group from spawn.peds; give them guns first (ped.give). fight: true makes them attack each other now. player: the name of the side the player is on; the others then feel the same for the player.`,
    example: 'const [a, b] = [await spawn.peds("a_m_x_aa_activewear_casual_mixed_mid_00", 2), await spawn.peds("a_m_x_aa_activewear_casual_mixed_mid_00", 2)]; return await world.sides({ red: a, blue: b }, { fight: true })' },
];

export function install({ me, sleep, until, GtaError, Ped, Group, globals }) {
  const batch = list => globals.native.batch(list);
  const feel = n => FEELS[n] ?? 'none';
  const nameOf = hash => { const h = u32(hash), g = NAMES.get(h); return Object.keys(GROUPS).find(k => GROUPS[k] === g) ?? g ?? '0x' + h.toString(16).toUpperCase(); };
  const read = async ped => {
    const [group, to, from, friend] = await batch([['GET_PED_RELATIONSHIP_GROUP_HASH', ped], ['GET_RELATIONSHIP_BETWEEN_PEDS', ped, me], ['GET_RELATIONSHIP_BETWEEN_PEDS', me, ped], ['_IS_FRIENDLY_WITH_PED', me, ped, false, false]]);
    return { group: u32(group), side: nameOf(group), towardsPlayer: feel(to), playerTowards: feel(from), friend: !!friend };
  };
  const join = async (ped, side) => {
    // A side without a name is told as its number; put back by it, someone is where they were.
    if (/^0x[0-9a-f]{1,8}$/i.test(String(side))) {
      const want = Number(side) >>> 0;
      await batch([['SET_PED_RELATIONSHIP_GROUP_HASH', ped, want]]);
      const now = await read(ped);
      if (now.group === want) return now;
      throw new GtaError(`ped.side("${side}"): the game has no such side.`);
    }
    const word = String(side).trim().toLowerCase().replace(/^the /, ''), known = GROUPS[word] ?? GROUPS[word.replace(/s$/, '')];
    // The game puts someone given a group it does not have back among ordinary people, so the reading says whether it exists.
    for (const g of known ? [known] : /^rel_/.test(word) ? [word] : [OWN + word]) {
      const want = joaatExact(g) >>> 0;
      NAMES.set(want, known ? g : word);
      await batch([['SET_PED_RELATIONSHIP_GROUP_HASH', ped, want]]);
      const now = await read(ped);
      if (now.group === want) return now;
      NAMES.delete(want);
    }
    throw new GtaError(`ped.side("${side}"): no such side. ${WORDS.map(w => `"${w}"`).join(', ')}; gangs: ${GANGS.join(', ')}; or one made with world.sides({ name: peds, ... }).`);
  };
  const shown = ({ group, ...r }) => ({ ...r, state: 'verified' });
  const one = async (ped, side) => shown(side === undefined ? await read(ped) : await join(ped, side));
  const people = list => (list instanceof Ped ? [list] : [...(list?.members ?? list ?? [])]);
  return { into: {
    Ped: { async side(side) { return await one(this, side); } },
    Group: { async side(side) { const out = []; for (const p of this.members) out.push(await one(p, side)); return { count: out.length, ...out[0], state: 'verified' }; } },
    world: {
      async sides(sides, { feeling = 'hate', fight = false, player } = {}) {
        const names = Object.keys(sides || {}), n = FEELS.indexOf(String(feeling).toLowerCase());
        if (names.length < 2 || names.length > 6) throw new GtaError('world.sides({ red: peds, blue: peds }): two to six sides, each with its people.');
        if (n < 1) throw new GtaError(`world.sides: feeling is one of ${FEELS.slice(1).join(', ')}.`);
        if (player !== undefined && !names.includes(player)) throw new GtaError(`world.sides: player is the name of a side: ${names.join(', ')}.`);
        const teams = names.map(name => ({ name, hash: joaatExact(OWN + name.toLowerCase()) >>> 0, peds: people(sides[name]) }));
        for (const t of teams) if (!t.peds.length || t.peds.some(p => !(p instanceof Ped))) throw new GtaError(`world.sides: "${t.name}" needs people: an array of peds, or a group from spawn.peds.`);
        for (const t of teams) NAMES.set(t.hash, t.name);
        await batch(teams.map(t => ({ name: 'ADD_RELATIONSHIP_GROUP', args: [t.hash | 0, { buf: 16 }] })));
        const set = [];
        for (const a of teams) {
          for (const b of teams) set.push(['SET_RELATIONSHIP_BETWEEN_GROUPS', a === b ? 2 : n, a.hash, b.hash]);
          if (player !== undefined) for (const [x, y] of [[a.hash, 'player'], ['player', a.hash]]) set.push(['SET_RELATIONSHIP_BETWEEN_GROUPS', a.name === player ? 2 : n, x, y]);
          for (const p of a.peds) set.push(['SET_PED_RELATIONSHIP_GROUP_HASH', p, a.hash]);
        }
        await batch(set);
        const pairs = teams.flatMap((a, i) => teams.slice(i + 1).map(b => [a, b]));
        const seen = await batch(pairs.map(([a, b]) => ['GET_RELATIONSHIP_BETWEEN_PEDS', a.peds[0], b.peds[0]]));
        const between = Object.fromEntries(pairs.map(([a, b], i) => [`${a.name} and ${b.name}`, feel(seen[i])])), agreed = seen.every(v => v === n);
        const out = { sides: Object.fromEntries(teams.map(t => [t.name, t.peds.length])), feeling: FEELS[n], between };
        if (!fight) return { ...out, state: agreed ? 'verified' : 'partial' };
        const all = teams.flatMap(t => t.peds);
        // 46: they fight whatever they have in their hands; the task is the one the game's own shoot-outs use.
        await batch(all.flatMap(p => [['SET_PED_FLEE_ATTRIBUTES', p, 0, false], ['SET_PED_COMBAT_ATTRIBUTES', p, 46, true], ['TASK_COMBAT_HATED_TARGETS', p, [0, 0, 0], 100, -1, 0, 0, 0, -1]]));
        const others = teams.flatMap(t => t.peds.map(p => [p, teams.find(x => x !== t).peds]));
        const count = async () => { const r = await batch(others.flatMap(([p, foes]) => foes.map(f => ['IS_PED_IN_COMBAT', p, f]))); let i = 0; return others.filter(([, foes]) => foes.map(() => r[i++]).some(Boolean)).length; };
        await until(async () => (await count()) >= all.length, { timeout: 3000, every: 250, soft: true });
        const fighting = await count();
        return { ...out, fighting, state: agreed && fighting >= all.length / 2 ? 'verified' : agreed || fighting ? 'partial' : 'failed' };
      },
    },
  } };
}

export const checks = [
  { name: 'words for a side that does not exist are refused', in: ['sim', 'game'], code: `
      const bad = await world.sides({ red: [] }).then(() => "accepted", e => e.message);
      const worse = await world.sides({ red: [me], blue: [me] }, { feeling: "love" }).then(() => "accepted", e => e.message);
      return bad.includes("two to six sides") && worse.includes("feeling is one of")` },
  { name: 'game: a friend, an enemy, a gang member, and two teams who fight each other', in: ['game'], changes: true, code: `
      const [x, y, z] = await me.pos(), model = "a_m_x_aa_activewear_casual_mixed_mid_00";
      const red = await spawn.peds(model, 2, { at: [x + 12, y - 3, z] }), blue = await spawn.peds(model, 2, { at: [x + 12, y + 5, z] });
      try {
        const [p] = red, friend = await p.side("friend"), enemy = await p.side("enemy"), gang = await p.side("kingfishers"), wrong = await p.side("nobody").then(() => "accepted", e => e.message);
        const war = await world.sides({ red, blue }, { fight: true }), now = await p.side();
        log(friend, enemy, gang, war, now);
        return friend.friend === true && friend.side === "friend" && enemy.friend === false && enemy.towardsPlayer === "hate" && gang.side === "kingfishers" && wrong.includes("no such side")
          && war.between["red and blue"] === "hate" && war.fighting >= 2 && now.side === "red";
      } finally { for (const g of [red, blue]) await g.delete(); }` },
];
