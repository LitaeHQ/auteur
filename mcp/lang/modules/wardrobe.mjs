// Clothing by kind: "a red dress", every hat, what somebody wears on their feet. The class of a piece comes from
// mcp/knowledge/clothing_classes.mjs (the game's own item categories); whether it is on is read back from the
// person's components, never taken from the answer of the call that put it there.
import { noLostOptions } from '../given.mjs';
import { CLASSES, classNamed, classOfSlot } from '../../knowledge/clothing_classes.mjs';

const COLOURS = ['black', 'white', 'grey', 'red', 'orange', 'yellow', 'green', 'teal', 'blue', 'navy', 'purple', 'pink', 'brown', 'beige'];
const ORDER = Object.keys(CLASSES);
const KEYS = ['category', 'type', 'colour', 'color', 'for', 'name', 'ped', 'limit'];
const FILLER = /^(a|an|the|some|any|my|his|her|their|pair|of|with|in|and|coloured|colored|clothes|clothing|piece)$/;

export const api = [
  { name: 'wardrobe.wear', sig: 'await wardrobe.wear(...pieces, { category, type, colour, name, for, ped } = {})', returns: '{ on: string[], notListed: { name, why }[], pieces: { id, name, class, slot, state }[], cameOff: { id, name, class, slot }[] }', tags: ['wardrobe', 'clothing', 'outfit', 'dress', 'wear', 'put on'],
    required: ['on', 'notListed'],
    summary: 'Put clothing, hair, make-up, jewellery or tattoos on the player, or on ped. A piece is a name, an id ("0x..."), a record, or a description: "red dress", "black boots". { category } alone picks one of that class (wardrobe.classes() lists them), narrowed by colour, type or words of the name. A description takes the first piece made for the person\'s sex that the game accepts. on = read back from what the person has on; notListed says why for the rest; cameOff lists what the game took off to make room, which can be more than the piece of the same kind (a shirt can cost the trousers).',
    example: 'const p = await spawn.ped("a_f_x_aa_activewear_casual_mixed_mid_00"); return await wardrobe.wear({ category: "dress", colour: "red", ped: p })' },
  { name: 'wardrobe.wearing', sig: 'await wardrobe.wearing(ped?, { category } = {})  |  wardrobe.takeOff(...pieces, { category, ped })  |  wardrobe.undress(ped?)  |  wardrobe.dress(ped?)  |  wardrobe.restore()  |  wardrobe.for(ped)', returns: '{ id, name, slot, class, colour }[]', tags: ['wardrobe', 'clothing', 'undress', 'outfit', 'take off', 'remove', 'wearing'],
    summary: 'What the person has on, each piece with its class (hat, shoes, dress...; null for parts of the body) and the slot it sits in. takeOff("hat") or takeOff({ category: "hat", ped }) takes off what is on of that class, and gives back what is left; undress takes everything off; dress puts the clothes back (restore for the player).',
    example: 'return (await wardrobe.wearing(me)).filter(x => x.class).map(x => `${x.class}: ${x.name}`)' },
  { name: 'wardrobe.find', sig: 'await wardrobe.find("red dress" | { category, type, colour, for, name }, { limit = 20 } = {})  |  await wardrobe.classes()', returns: 'clothing records ({ id, name, class, type, for, colourName, price, classSure }), .matched = how many in all  |  { class, pieces, words }[]', tags: ['wardrobe', 'clothing', 'category', 'class', 'shop', 'catalogue'],
    summary: 'The clothing catalogue by kind (6,151 pieces, each with a class). category is a class ("hat", "trousers", "make-up"), a group of them ("bottoms" = trousers, shorts and skirts; "tops", "footwear", "jewellery") or an everyday word for one ("pants", "sunglasses"); colour is one of ' + COLOURS.join(', ') + '; for is "men" or "women" (pieces for both are kept). Works with the game closed.',
    example: 'const hats = await wardrobe.find({ category: "hat", colour: "white", for: "women" }, { limit: 5 }); return [hats.matched, hats.map(h => h.name)]' },
];

export function install(ctx) {
  const { req, handleOf, GtaError, Entity, me, sleep, know, E, call1 } = ctx;
  const listOf = (v, what) => { if (!v || typeof v !== 'object' || Array.isArray(v)) throw new GtaError(`${what} takes { ${KEYS.join(', ')} }.`); noLostOptions(v, KEYS, what, GtaError); const bad = Object.keys(v).filter(k => !KEYS.includes(k)); if (bad.length) throw new GtaError(`${what} has no option ${bad.map(k => `"${k}"`).join(', ')}. Options: ${KEYS.join(', ')}.`); return v; };
  const isOptions = x => x && typeof x === 'object' && !Array.isArray(x) && !(x instanceof Entity) && !x.id && !x.hash;
  const catalogue = async () => { const K = await know(); if (!K) throw new GtaError('The knowledge base is not built yet (node mcp/knowledge/build.mjs --all).'); return K; };
  const kindOf = word => {
    const k = classNamed(word);
    if (!k) throw new GtaError(`No kind of clothing called "${word}". Kinds: ${Object.keys(CLASSES).join(', ')}; groups: ${[...new Set(Object.values(CLASSES).map(c => c.group))].join(', ')}.`);
    return k;
  };
  const colourOf = word => {
    const w = String(word).toLowerCase().replace('gray', 'grey');
    if (!COLOURS.includes(w)) throw new GtaError(`No colour "${word}". Colours: ${COLOURS.join(', ')}. A shade in the piece's name goes in name: { name: "burgundy" }.`);
    return w;
  };

  // "red cowboy boots" -> { kind: shoes, colour: red, words: [cowboy, boots] }. words rank the pieces of the kind.
  const read = text => {
    const ws = String(text).toLowerCase().replace(/[^a-z0-9\- ]+/g, ' ').split(/\s+/).filter(w => w && !FILLER.test(w));
    const out = { words: [] }, used = new Set();
    for (let n = 3; n >= 1 && !out.kind; n--) for (let i = ws.length - n; i >= 0 && !out.kind; i--) {
      const phrase = ws.slice(i, i + n).join(' '), k = classNamed(phrase);
      if (k) { out.kind = k; for (let j = i; j < i + n; j++) used.add(j); out.words.push(...ws.slice(i, i + n)); }
    }
    ws.forEach((w, i) => {
      if (used.has(i)) return;
      const c = w.replace('gray', 'grey');
      if (COLOURS.includes(c)) out.colour = c;
      else if (/^(men|mens|man|male)$/.test(w)) out.for = 'men';
      else if (/^(women|womens|woman|female|ladies)$/.test(w)) out.for = 'women';
      else { out.words.push(w); (out.must ??= []).push(w); }
    });
    return out;
  };
  const search = async (what, extra = {}) => {
    const K = await catalogue();
    const o = isOptions(what) ? listOf(what, 'wardrobe.find') : {}, said = typeof what === 'string' ? read(what) : { words: [] };
    const kind = o.category !== undefined ? kindOf(o.category) : said.kind, colour = o.colour ?? o.color ?? said.colour;
    const want = colour && colourOf(colour), sex = o.for ?? said.for ?? extra.for;
    if (sex !== undefined && !['men', 'women'].includes(sex)) throw new GtaError(`for is "men" or "women", got ${JSON.stringify(sex)}.`);
    const must = [...(said.must || []), ...(o.name ? String(o.name).toLowerCase().split(/\s+/) : []), ...(o.type ? String(o.type).toLowerCase().split(/\s+/) : [])];
    const words = [...said.words, ...must];
    if (!kind && !must.length && !want) throw new GtaError('Say which clothing: a kind ("dress"), a colour, or words of its name.');
    // Whole words, or the start of one ("sweat" in "sweatshirt"): "face" is not in "Ratface".
    const plain = v => ' ' + String(v).toLowerCase().replace(/[^a-z0-9]+/g, ' ') + ' ';
    const text = r => plain(`${r.name} ${r.type || ''} ${(r.tags || []).join(' ')}`);
    const has = (t, w) => t.includes(plain(w).trimEnd()) || (w.length > 4 && w.endsWith('s') && t.includes(plain(w.slice(0, -1)).trimEnd()));
    const hits = [];
    for (const r of K.all('clothing')) {
      if (kind && !(kind.class ? r.class === kind.class : kind.group ? CLASSES[r.class]?.group === kind.group : r.type === kind.type)) continue;
      if (want && r.colourName !== want && !(r.tags || []).includes(want)) continue;
      if (sex && r.for && r.for !== sex) continue;
      const t = text(r);
      if (!must.every(w => has(t, w))) continue;
      // In its name counts for more than in its tags; the main colour for more than a second one.
      const n = plain(r.name);
      hits.push([words.reduce((a, w) => a + (has(n, w) ? 2 : has(t, w) ? 1 : 0), 0) + (want && r.colourName === want ? 1 : 0) + (sex && r.for === sex ? 1 : 0), r]);
    }
    // Among equals the group's first class leads: for "footwear" that is shoes, not socks.
    const rank = r => ORDER.indexOf(r.class);
    return hits.sort((a, b) => b[0] - a[0] || rank(a[1]) - rank(b[1]) || a[1].name.localeCompare(b[1].name)).map(h => h[1]);
  };

  const components = async ped => {
    const r = await req('metaped.components', { ped: await handleOf(ped) });
    if (!r || r.ok === false || !r.value?.components) throw new GtaError(`What this person wears can't be read${r?.reason ? ': ' + r.reason : ''}.`);
    return r.value.components;
  };
  const key = id => '0x' + String(id).replace(/^0x/i, '').toUpperCase().padStart(8, '0');
  const describe = (c, K) => {
    const rec = K?.get('clothing', key(c.item));
    const cls = rec?.class || classOfSlot(c.category);
    return { id: key(c.item), name: rec?.name || (cls ? `${cls} ${key(c.item)}` : key(c.item)), slot: c.category || '', class: cls, ...(rec?.colourName && { colour: rec.colourName }) };
  };
  const wearing = async (ped = me, opts) => {
    if (isOptions(ped)) { opts = ped; ped = opts.ped ?? me; }
    const { category } = opts ? listOf(opts, 'wardrobe.wearing') : {};
    const kind = category !== undefined ? kindOf(category) : null, K = await know();
    const all = (await components(ped)).map(c => describe(c, K));
    return kind ? all.filter(x => (kind.class ? x.class === kind.class : kind.group ? CLASSES[x.class]?.group === kind.group : K?.get('clothing', x.id)?.type === kind.type)) : all;
  };

  // Puts one piece on and waits until the person's components hold it, a few frames after the call. A piece that is
  // not in memory yet is only asked for by the first call, so it is asked again until it is there.
  const putOn = async (ped, id) => {
    const start = Date.now(), handle = await handleOf(ped);
    for (;;) {
      const r = await req('metaped.equip', { ped: handle, item: id }).catch(e => ({ ok: false, state: 'failed', reason: e.message }));
      if (r.value?.equipped) return { state: 'verified' };
      if (r.state === 'refused' || r.state === 'failed' || r.state === 'unsupported' || r.ok === false) return { state: r.state || 'failed', why: r.reason || 'the game did not take it' };
      for (let i = 0; i < 4; i++) {
        await sleep(100);
        if ((await components(ped)).some(c => key(c.item) === key(id))) return { state: 'verified' };
      }
      if (Date.now() - start > 6000) return { state: 'dispatched', why: 'asked for, but not on after 6 s (its files did not load, or something else covers its place)' };
    }
  };
  const split = items => { const flat = items.flat(); return isOptions(flat.at(-1)) ? [flat.slice(0, -1), listOf(flat.at(-1), 'wardrobe')] : [flat, {}]; };

  return {
    into: {
      wardrobe: {
        async find(what, { limit = 20 } = {}) {
          const hits = await search(what);
          return Object.assign(hits.slice(0, limit), { matched: hits.length });
        },
        async classes() {
          const n = {};
          for (const r of (await catalogue()).all('clothing')) n[r.class] = (n[r.class] || 0) + 1;
          return Object.entries(CLASSES).map(([k, v]) => ({ class: k, group: v.group, pieces: n[k] || 0, words: v.words }));
        },
        wearing,
        async wear(...items) {
          const [given, opts] = split(items), ped = opts.ped ?? me, K = await know();
          const { ped: _, limit: __, ...ask } = opts, asked = Object.keys(ask).length > 0;
          if (!given.length && !asked) throw new GtaError('wardrobe.wear(...pieces): give a name, a description ("red dress"), an id, a record, or { category }.');
          const sex = (await call1('IS_PED_MALE', ped)) ? 'men' : 'women';
          const on = [], notListed = [], pieces = [], before = await components(ped);
          for (const it of given.length ? given : [null]) {
            // An id, a record or an exact name is that one piece. Anything else describes one: several are tried.
            const exact = it && typeof it === 'object' ? it : /^0x[0-9a-f]{1,8}$/i.test(String(it).trim()) ? { id: String(it).trim(), name: K?.get('clothing', key(String(it).trim()))?.name || String(it) } : it && K?.get('clothing', String(it).trim());
            let list = exact ? [exact] : null, label = exact?.name || (it ?? Object.entries(ask).map(([k, v]) => `${k} ${v}`).join(', '));
            if (!list) {
              const q = it ? { ...read(it) } : null;
              list = await search(it ? (asked ? { ...ask, category: ask.category ?? (q.kind?.class || q.kind?.group || q.kind?.type), colour: ask.colour ?? ask.color ?? q.colour, name: [ask.name, ...(q.must || [])].filter(Boolean).join(' ') || undefined } : it) : ask, { for: sex });
              // Words that name no kind are looked up by meaning; a kind that was named is never swapped for another.
              if (!list.length && it && !q.kind && !asked) list = [await E.resolveClothing(it).catch(() => null)].filter(Boolean);
              if (!list.length) { notListed.push({ name: label, why: `no such piece for ${sex} in the catalogue` }); continue; }
            }
            let last = null;
            for (const rec of list.slice(0, exact ? 1 : 4)) {
              const id = rec.id || rec.hash;
              if (!id) { last = { rec, why: 'no item id on its record' }; continue; }
              const r = await putOn(ped, key(id));
              if (r.state === 'verified') {
                const c = (await components(ped)).find(x => key(x.item) === key(id));
                on.push(rec.name || label); pieces.push({ ...describe(c, K), state: 'verified' }); last = null; break;
              }
              last = { rec, ...r };
            }
            if (last) notListed.push({ name: last.rec.name || label, why: last.why + (last.rec.for && last.rec.for !== sex ? ` (made for ${last.rec.for})` : '') });
          }
          // A piece takes its place from what was there, and now and then from more than that: a shirt can push out the
          // trousers it does not go with. Said, so nobody is left half dressed unnoticed.
          const now = new Set((await components(ped)).map(c => c.item));
          const cameOff = before.filter(c => !now.has(c.item)).map(c => describe(c, K)).filter(x => x.class);
          return { on, notListed, pieces, cameOff };
        },
        async takeOff(...items) {
          const [given, opts] = split(items), ped = opts.ped ?? me, ids = new Set();
          if (opts.category) for (const x of await wearing(ped, { category: opts.category })) ids.add(x.id);
          for (const it of given) {
            const kind = typeof it === 'string' && classNamed(it), rec = kind ? null : await E.resolveClothing(it).catch(() => null);
            if (kind) for (const x of await wearing(ped, { category: it })) ids.add(x.id);
            else {
              const id = rec?.id || rec?.hash || (typeof it === 'string' ? it : it?.id);
              if (!/^(0x)?[0-9a-f]{1,8}$/i.test(String(id ?? ''))) throw new GtaError(`wardrobe.takeOff: no kind or piece of clothing called ${JSON.stringify(it)}. wardrobe.wearing(ped) lists what is on.`);
              ids.add(id);
            }
          }
          for (const id of ids) await req('metaped.remove', { ped: await handleOf(ped), item: id });
          return await wearing(ped);
        },
      },
    },
  };
}

export const checks = [
  { name: 'wardrobe: clothing is found by class, colour and sex', code: 'const d = await wardrobe.find("red dress", { limit: 50 }), all = await wardrobe.classes(), hats = await wardrobe.find({ category: "hat", for: "men" }, { limit: 999 }); let refused = ""; try { await wardrobe.find({ category: "spaceship" }); } catch (e) { refused = e.message; } await expect("every red dress is a dress and red", d.length > 0 && d.every(x => x.class === "dress" && x.tags.includes("red"))); await expect("every piece has a class", all.reduce((a, c) => a + c.pieces, 0) === await facts.count("clothing")); await expect("no hat for women only", hats.length > 50 && hats.every(h => h.class === "hat" && h.for !== "women")); await expect("an unknown kind is refused", /No kind of clothing/.test(refused)); log(JSON.stringify([d.matched, hats.matched, all.length])); return true' },
  { name: 'wardrobe: a described piece goes on and is held where its class belongs', changes: true, in: ['game'], code: 'const raw = async p => (await metaped.components(p)).value.components; const f = await spawn.ped("a_f_x_aa_activewear_casual_mixed_mid_00", { hold: true }), m = await spawn.ped("a_m_x_aa_activewear_sport_mixed_mid_00", { hold: true }); const out = {}; for (const [ask, slot] of [["red dress", "dress"], ["blue jeans", "pants"], ["black hat", "hats"], ["white sneakers", "shoes"], ["sunglasses", "shades"], ["necklace", "necklaces"]]) { const had = new Set((await raw(f)).map(c => c.item)), r = await wardrobe.wear(ask, { ped: f }), now = (await raw(f)).find(c => c.item === r.pieces[0]?.id); out[ask] = [r.on[0], now?.category]; await expect(ask + " was not on before", r.pieces.length === 1 && !had.has(r.pieces[0].id)); await expect(ask + " is held in " + slot, now?.category === slot || (slot === "shades" && now?.category === "0xAA762282")); } const wrong = await wardrobe.wear("red dress", { ped: m }); await expect("no dress goes on a man", wrong.on.length === 0 && wrong.notListed.length === 1 && !(await raw(m)).some(c => c.category === "dress")); log(JSON.stringify([out, wrong.notListed])); return true' },
  { name: 'wardrobe: what is on of a kind comes off, and only that', changes: true, in: ['game'], code: 'const p = await spawn.ped("a_f_x_aa_activewear_casual_mixed_mid_00", { hold: true }); const put = await wardrobe.wear({ category: "hat", colour: "black", ped: p }); const shoes = await wardrobe.wear("sneakers", { ped: p }); const hats = await wardrobe.wearing(p, { category: "hat" }); await expect("one hat is on", hats.length === 1 && hats[0].id === put.pieces[0].id); await wardrobe.takeOff("hat", { ped: p }); const gone = await until(async () => (await metaped.components(p)).value.components.every(c => c.category !== "hats"), 3000).then(() => true, () => false); await expect("no hat is left", gone); await expect("the shoes stayed", (await metaped.components(p)).value.components.some(c => c.item === shoes.pieces[0].id)); log(JSON.stringify([put.on, shoes.on])); return true' },
  { name: 'people: one without a known name is made from a description', changes: true, in: ['game'], code: 'const rec = (await facts.find("unnamed man coast guard", { kinds: ["ped"], limit: 1 }))[0]; const full = await facts.get("ped", rec.id); const p = await spawn.ped("unnamed man coast guard"), w = await spawn.ped("unnamed woman stripper"); const model = String(await p.$.GET_ENTITY_MODEL()), other = String(await w.$.GET_ENTITY_MODEL()); await expect("the record has no name, only a key", full.unnamed === true && /^0x/.test(full.model)); await expect("the model that stands there is the one of the record", model === full.key && other !== full.key); await expect("a man", (await p.$.IS_PED_MALE()) == true && (await p.$.IS_PED_HUMAN()) == true); await expect("and a woman", (await w.$.IS_PED_MALE()) == false); log(JSON.stringify([rec.name, w.label])); return true' },
];
