// What each Look of a character consists of, known without wearing it: looks.list says it per Look, looks.query filters
// one model's Looks, looks.find all models, and looks.pieces tells the color, print and length of each piece. The
// knowledge is mcp/knowledge/look_parts.mjs (the game's own files); a live list is joined to it by the Look's id, never
// by its place in the list.
import { noLostOptions } from '../given.mjs';
import { lookParts, looksOf, wearsOf, filterOf, alone, notOne, piecesOf, HOW_TO_GET } from '../../knowledge/look_parts.mjs';

export const api = [
  { name: 'looks.query', sig: 'await looks.query(pedOrModel, { has, lacks, where: object, limit } = {})', returns: '{ looks: { index, id, wears }[], of, decided, meant, unknown, from, reason? }', tags: ['look with a hat', 'look without a hat', 'which look has', 'filter looks', 'outfit with', 'outfit without', 'variant', 'find an outfit', 'wears', 'contains', 'outfit by color', 'red dress', 'striped shirt', 'long coat', 'short skirt', 'short sleeves'],
    required: ['looks', 'decided'],
    summary: 'The Looks of one ped or model that have every piece in has and none of those in lacks, at once and without wearing them. Pieces are words: a kind as in wardrobe.classes() ("hat", "trousers", "glasses"), a group ("footwear", "bottoms"), others a shop has not ("tie", "badge", "apron", "holster"), or a narrower name ("cowboy hat", "suit jacket", "jeans"). How it looks goes with it, all on the same piece: a color ("red", "dark blue", "black and white"), a print (striped, checked, floral, tropical, camouflage, leopard print, dotted, paisley, tie-dye, plain, patterned, with a logo) and a length ("long coat", "short skirt", "knee length", "short sleeves", "cropped", "knee high boots"): has: "striped shirt with short sleeves". "red" alone is any main piece in red. meant says how each word was read. When no piece in the game is all of that, looks is empty and none names the nearest pieces and what they miss. where: a function of the look ({ index, id, wears }). decided: false with the reason when a word can not be answered: no piece has that name. unknown counts Looks whose pieces are not known; they are in neither answer. Works with the game closed for a model name. Then ped.wearLook(index).',
    example: 'const r = await looks.query("cs_brian_heder", { has: "glasses", lacks: ["hat", "jacket"] }); return r.decided ? r.looks : r.reason' },
  { name: 'looks.find', sig: 'await looks.find({ has, lacks, query, where: object, limit = 10 })', returns: '{ models: { model, name, gender, of, looks: { index, id, wears }[] }[], matched, decided, meant, from, alone?, reason? }', tags: ['which character has a look with', 'who wears', 'person wearing', 'character with a hat', 'somebody in a suit', 'model with outfit', 'find a ped by clothes', 'look with', 'cast by clothes', 'woman in a red coat', 'man in a blue shirt', 'person in black', 'clothes by color', 'someone in stripes'],
    required: ['models', 'decided'],
    summary: 'Which characters have a Look with these pieces: the same has and lacks as looks.query, over all 2,700 models, from the game\'s files (no game needed). query and where narrow the people as facts.query("ped") does (query: "police", where: { gender: "female" }). Models with the largest share of fitting Looks come first; each lists up to 5 of them, matching says how many there are. Colors, prints and lengths as in looks.query ("long black dress", "white sneakers and a blue cap"). No piece in the game is all of a word: models is empty, none says what comes nearest and misses which words, and nearest lists the people who wear that. Nobody fits otherwise: alone counts the models for each word by itself. Put one on with spawn.ped(model) and ped.wearLook(index), or on somebody else with ped.wearLook(index, model). facts.peds({ look: { has, lacks } }) gives the same people as records.',
    example: 'const r = await looks.find({ has: ["hat", "suit jacket"], lacks: "glasses", where: { gender: "male" }, limit: 5 }); const m = r.models[0]; const p = await spawn.ped(m.model, { hold: true }); return await p.wearLook(m.looks[0].index)' },
  { name: 'looks.pieces', sig: 'await looks.pieces(pedOrModel, index)', returns: '{ class, name, colour, colourFrom, second?, print, rgb?, hem?, sleeves?, says }[]', tags: ['colour of clothes', 'color of an outfit', 'what color is the shirt', 'print of a shirt', 'how long is the coat', 'pieces of a look', 'describe an outfit'],
    summary: 'Every piece of one Look, with how it looks: the color by name and as RGB (the main cloth, before light falls on it), a second color, the print, where the hem ends (waist, hip, thigh, knee, calf, ankle; for boots the top of the shaft) and the sleeves (none, short, three-quarter, long). From the game\'s files, so nobody has to wear it. colourFrom says whether the name is the game\'s own or worked out. Null is not known: the color of hair and of most jewellery, and the hem of a shirt that is tucked in.',
    example: 'const r = await looks.find({ has: "long black dress", limit: 1 }); return await looks.pieces(r.models[0].model, r.models[0].looks[0].index)' },
];

const NOT_HERE = `what each Look consists of is not on this machine: ${HOW_TO_GET} reads it out of the game's files`;
const idOf = l => '0x' + String(l.id).replace(/^0x/i, '').toUpperCase().padStart(8, '0');
const source = D => `the game's files, build ${D.build}, joined by the Look's id${D.colours ? '' : ` (which pieces, not their colours: ${HOW_TO_GET} adds those)`}`;

export function install({ req, handleOf, GtaError, GameError, E, globals }) {
  const asOptions = (o, call, names) => {
    if (o === null || typeof o !== 'object' || Array.isArray(o)) throw new GtaError(`${call} takes options: { ${names.join(', ')} }.`);
    noLostOptions(o, names, call, GtaError);
    return o;
  };
  // Adds to a list of Looks what each consists of.
  const describe = (list, model) => {
    const D = lookParts(), known = D && model ? new Map((looksOf(model) || []).map(l => [l.id, l])) : new Map();
    const looks = list.map(l => { const k = known.get(idOf(l)); return k && !k.whole ? { ...l, wears: wearsOf(k) } : { ...l, wears: null }; });
    const unknown = looks.filter(l => !l.wears).map(l => l.index);
    return { looks, parts: { from: D ? source(D) : null, known: looks.length - unknown.length, ...(unknown.length && { unknown, why: D ? 'the files list no pieces for these Looks: wear one and read ped.metaped()' : NOT_HERE }) } };
  };
  const list = async target => {
    let r, model = null;
    if (typeof target === 'string' && !/^0x[0-9a-f]+:0x[0-9a-f]+$/i.test(target)) {
      const rec = await E.resolve('ped', target).catch(() => null);
      model = (rec && (rec.model || rec.id)) || target;
      // The game answers a name it does not have with whatever stands nearest in its own list, so the files say it first.
      if (!rec && lookParts() && !looksOf(model)) throw new GtaError(`looks.list: no person is called "${target}".${await E.nearest('ped', target)}`);
      try { r = await req('looks.list', { model }); if (r.ok === false) throw new Error(r.reason || r.state); }
      catch (e) {
        // The files hold the same Looks in the same order, so a closed game is no reason to stop.
        const own = looksOf(model);
        if (!own) throw e instanceof GameError || !lookParts() ? e : new GtaError(`looks.list("${target}"): ${e.message}`);
        r = { ok: true, state: 'from files', value: { count: own.length, model, looks: own.map((l, index) => ({ index, id: l.id })) }, note: `not asked of the game (${String(e.message).split('\n')[0].slice(0, 160)})` };
      }
    } else r = await req('looks.list', { ped: await handleOf(target) });
    if (!r?.value?.looks) return r;
    return { ...r, value: { ...r.value, ...describe(r.value.looks, r.value.model ?? model) } };
  };
  const query = async (target, o = {}) => {
    const { has, lacks, where, limit } = asOptions(o, 'looks.query', ['has', 'lacks', 'where', 'limit']);
    const r = await list(target), all = r?.value?.looks || [], D = lookParts();
    if (!D && (has !== undefined || lacks !== undefined)) return { looks: [], of: all.length, decided: false, reason: NOT_HERE };
    const f = D ? filterOf({ has, lacks }) : { asked: 0, meant: {} };
    if (f.undecided) return { looks: [], of: all.length, decided: false, meant: f.meant, reason: f.undecided };
    const own = new Map((D && looksOf(r.value.model) || []).map(l => [l.id, l]));
    const unknown = f.asked ? all.filter(l => !l.wears).map(l => l.index) : [];
    if (unknown.length && unknown.length === all.length) return { looks: [], of: all.length, decided: false, unknown: unknown.length, meant: f.meant, reason: r.value.parts.why };
    const hits = all.filter(l => (!f.asked || (l.wears && f.test(own.get(idOf(l))))) && (typeof where !== 'function' || where(l)));
    // A piece nobody in the game wears: nothing fits, and what comes nearest is said and listed apart.
    const near = f.none && all.filter(l => l.wears && f.nearest.test(own.get(idOf(l))) && (typeof where !== 'function' || where(l)));
    return { looks: limit ? hits.slice(0, limit) : hits, ...(f.none && { none: f.none, nearest: near.slice(0, limit ?? 5), reason: notOne(f) }), matched: hits.length, of: all.length, decided: true, meant: f.meant, unknown: unknown.length, ...(unknown.length && { unknownLooks: unknown }), from: r.value.parts.from };
  };
  const find = async (o = {}) => {
    const { has, lacks, query: words, where, limit = 10 } = asOptions(o, 'looks.find', ['has', 'lacks', 'query', 'where', 'limit']);
    const D = lookParts();
    if (!D) return { models: [], matched: 0, decided: false, reason: NOT_HERE };
    const f = filterOf({ has, lacks });
    if (!f.asked) throw new GtaError('looks.find needs has or lacks: which pieces, e.g. { has: ["hat", "tie"], lacks: "glasses" }. To find people by anything else: facts.peds({ query, where }).');
    if (f.undecided) return { models: [], matched: 0, decided: false, meant: f.meant, reason: f.undecided };
    const rows = await globals.facts.query('ped', { look: { ...(has !== undefined && { has }), ...(lacks !== undefined && { lacks }) }, ...(words !== undefined && { query: words }), ...(where !== undefined && { where }) });
    // withLook gives the wearers of the nearest piece when nobody wears the one asked for, each marked with what is missing.
    const best = rows.map(r => ({ r, looks: r.fittingLooks, of: r.fittingOf })).sort((a, b) => b.r.fittingShare - a.r.fittingShare);
    const listed = best.slice(0, limit).map(({ r, looks, of }) => { const own = looksOf(r.model || r.id); return { model: r.model || r.id, name: r.name, ...(r.gender && { gender: r.gender }), of, matching: looks.length, looks: looks.slice(0, 5).map(i => ({ index: i, id: own[i].id, wears: wearsOf(own[i]) })) }; });
    if (f.none) return { models: [], matched: 0, decided: true, meant: f.meant, none: f.none, nearest: listed, reason: notOne(f), from: source(D) };
    return { models: listed, matched: best.length, decided: true, meant: f.meant, ...(!best.length && { alone: alone({ has, lacks }) }), from: source(D) };
  };
  const pieces = async (target, index) => {
    if (!Number.isInteger(index) || index < 0) throw new GtaError(`looks.pieces(pedOrModel, index): the number of a Look, from 0. Got ${JSON.stringify(index)}.`);
    const r = await list(target), l = (r?.value?.looks || []).find(x => x.index === index), own = l && looksOf(r.value.model)?.find(x => x.id === idOf(l));
    if (!l) throw new GtaError(`looks.pieces: there is no Look ${index}; it has ${r?.value?.looks?.length ?? 0}, from 0.`);
    if (!own || own.whole) throw new GtaError(`looks.pieces: ${lookParts() ? 'the files list no pieces for this Look: put it on and read ped.metaped()' : NOT_HERE}.`);
    return piecesOf(own);
  };
  return { into: { looks: { list, query, find, pieces }, Ped: { async looks() { return await list(this); } } } };
}

// Models of every sort: story and ambient, men and women.
const SAMPLE = ['cs_brian_heder', 'cs_raul', 'player_story000_00', 'player_story000_01', 's_m_x_aa_securityguard_00', 'a_m_x_aa_localdaywear_casual_mixed_mid_00', 'a_f_o_aa_activewear_casual_mixed_mid_00', 's_m_x_aa_constructionworker_00', 's_m_x_mc_firefighteruniform_00', 's_f_x_vd_policeairport_00'];
export const checks = [
  { name: 'game: 50 Looks of ten models are worn, and what is on is what the files said', in: ['game'], changes: true, timeoutS: 170, code: `
    // Two pieces have two names for the same thing: a bikini goes on the part for underwear, and the shop sells the
    // tights that go under everything ("basebottoms") as leggings.
    const same = c => c === "swimwear" ? "underwear" : c, sorts = l => [...new Set(l.map(same))].sort();
    const SKIP = ["grill", "eyebrows", "body hair", "nails", "beard colour", "hair colour", "tattoo"];
    const known = new Set((await wardrobe.classes()).map(c => c.class ?? c.name ?? c)), rows = [];
    const one = async model => {
      const list = (await looks.list(model)).value, n = list.looks.length, p = await spawn.ped(model, { hold: true });
      try {
        for (const i of new Set([1, 2, 3, 4, 5].map(k => Math.floor(k * (n - 1) / 5)))) {
          const l = list.looks[i]; if (!l.wears) continue;
          await p.wearLook(i); await sleep(400);
          const on = sorts((await wardrobe.wearing(p)).map(x => x.slot === "basebottoms" ? "underwear" : x.class).filter(c => c && !SKIP.includes(c))), said = sorts(Object.keys(l.wears).filter(c => known.has(c) && !SKIP.includes(c)));
          rows.push({ model, i, ok: on.every(c => said.includes(c)) && said.every(c => on.includes(c)), on, said });
        }
      } finally { await p.delete(); }
    };
    const work = ${JSON.stringify(SAMPLE)};
    await Promise.all([0, 1, 2].map(async k => { for (let j = k; j < work.length; j += 3) await one(work[j]); }));
    const bad = rows.filter(r => !r.ok);
    log("worn as said:", rows.length - bad.length, "of", rows.length, "over", new Set(rows.map(r => r.model)).size, "models", bad.slice(0, 6));
    return rows.length >= 40 && new Set(rows.map(r => r.model)).size >= 8 && !bad.length` },
  { name: 'game: the Looks of the files are those of the game, in its order, also past the 128th', in: ['game'], changes: true, code: `
    const l = (await looks.list("player_story000_00")).value; await expect("all of them are listed: " + l.count, l.count > 200 && l.parts.known >= l.count - 1);
    const q = await looks.query("player_story000_00", { has: "jacket", lacks: "hat" }), last = q.looks.at(-1); log(q.matched, q.of, last);
    await expect("some fit and each has a jacket and no hat", q.decided && q.matched > 0 && q.looks.every(x => x.wears.jacket && !x.wears.hat));
    const p = await spawn.ped("player_story000_00", { hold: true });
    try { const r = await p.wearLook(last.index); await sleep(400); const on = (await wardrobe.wearing(p)).map(x => x.class); log(r.state, on); return r.value.lookId === last.id && on.includes("jacket") && !on.includes("hat"); } finally { await p.delete(); }` },
  { name: 'game: somebody found by color, print and length is put on, and what is worn is that piece', in: ['game'], changes: true, timeoutS: 90, code: `
    const asks = [["red dress", x => x.class === "dress" && x.colour === "red"], ["striped shirt, short sleeves", x => x.print === "striped" && x.sleeves === "short"], ["white sneakers and a blue cap", x => x.class === "hat" && /blue|navy/.test(x.colour)]];
    for (const [has, fits] of asks) {
      const r = await looks.find({ has, limit: 1 }), m = r.models[0], i = m.looks[0].index, said = await looks.pieces(m.model, i), p = await spawn.ped(m.model, { hold: true });
      try { const w = await p.wearLook(i); await sleep(300); const on = (await wardrobe.wearing(p)).map(x => x.class), piece = said.find(fits); log(has, m.model, i, piece?.says); await expect(has + ": the Look has it and its kind is on", w.value.lookId === m.looks[0].id && piece && on.includes(piece.class)); } finally { await p.delete(); }
    }
    const coat = await looks.find({ has: "long red coat" });
    return coat.models.length === 0 && coat.none[0].missing.includes("long") && coat.nearest.length > 0` },
  { name: 'sim: a Look the files do not know is said to be unknown, never guessed', in: ['sim'], changes: true, code: `
    const p = await spawn.ped("cs_mandy"); try { const l = await looks.list(p), q = await looks.query(p, { has: "hat" }); log(l, q);
    return l.value.looks.every(x => x.wears === null) && l.value.parts.known === 0 && q.decided === false && !!q.reason && q.looks.length === 0; } finally { await p.delete(); }` },
];
