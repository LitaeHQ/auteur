// Finds the addresses Auteur uses in an exe, from fingerprints: what the code around each address looks like, with every
// address, register and stack distance left out. learn() makes the fingerprints from a build whose addresses are known;
// find() uses nothing but them. An address is taken only when what points at it agrees; anything else is reported.
import { readFunction, makeReader, functionAt, textHash, mix } from './image.mjs';
import { decode, ins } from './x86.mjs';

const GRAM = 4, KEEP = 40, BITS = 24, SIZE = 1 << BITS;
const LONGEST = 9000;       // instructions of a function that are compared
const WITNESSES = 10;       // functions kept per address
const slot = h => h >>> (32 - BITS);
const gram = (w, i) => mix(mix(mix(w[i], w[i + 1]), w[i + 2]), w[i + 3]);
const short = h => (h ^ (h >>> 16)) & 0xFFFF;
const kindOf = k => k.startsWith('fn') ? 'fn' : k;

function eachFunction(img, reader, visit) {
    const { start, end, length } = img.functions;
    for (let f = 0; f < length; ++f) visit(f, readFunction(img, start[f], end[f], reader));
}

// ---- Comparing two functions -----------------------------------------------------------------
// The longest common run of words in order: pairs[i] = j for each instruction of a that stands in b as j, else -1.
export function align(a, b) {
    const pairs = new Int32Array(a.length).fill(-1);
    alignPart(a, 0, a.length, b, 0, b.length, pairs);
    return pairs;
}
function alignPart(a, s, n, b, z, m, pairs) {
    while (s < n && z < m && a[s] === b[z]) pairs[s++] = z++;
    while (n > s && m > z && a[n - 1] === b[m - 1]) pairs[--n] = --m;
    const p = n - s, q = m - z;
    if (p <= 0 || q <= 0) return;
    if (p * q > 400000) {  // too long to compare whole: cut where a run of words stands once in each
        const cuts = onceInBoth(a, s, n, b, z, m);
        for (const [i, j] of cuts) { if (i < s || j < z) continue; alignPart(a, s, i, b, z, j, pairs); s = i; z = j; }
        if (cuts.length) alignPart(a, s, n, b, z, m, pairs);
        return;
    }
    const w = q + 1, t = new Uint16Array((p + 1) * w);
    for (let i = p - 1; i >= 0; --i) for (let j = q - 1; j >= 0; --j)
        t[i * w + j] = a[s + i] === b[z + j] ? t[(i + 1) * w + j + 1] + 1 : Math.max(t[(i + 1) * w + j], t[i * w + j + 1]);
    for (let i = 0, j = 0; i < p && j < q;) {
        if (a[s + i] === b[z + j] && t[i * w + j] === t[(i + 1) * w + j + 1] + 1) pairs[s + i++] = z + j++;
        else if (t[(i + 1) * w + j] >= t[i * w + j + 1]) ++i; else ++j;
    }
}
function onceInBoth(a, s, n, b, z, m) {
    const RUN = 6, count = (x, from, to) => {
        const at = new Map();
        for (let i = from; i + RUN <= to; ++i) { let h = 7; for (let k = 0; k < RUN; ++k) h = mix(h, x[i + k]); at.set(h, at.has(h) ? -1 : i); }
        return at;
    };
    const one = count(a, s, n), two = count(b, z, m), both = [];
    for (const [h, i] of one) if (i >= 0 && two.get(h) >= 0) both.push([i, two.get(h)]);
    both.sort((x, y) => x[0] - y[0]);
    const tails = [], back = new Int32Array(both.length).fill(-1);  // the longest rising run of places in b
    both.forEach(([, j], k) => {
        let lo = 0, hi = tails.length;
        while (lo < hi) { const c = (lo + hi) >> 1; if (both[tails[c]][1] < j) lo = c + 1; else hi = c; }
        if (lo) back[k] = tails[lo - 1];
        tails[lo] = k;
    });
    const out = [];
    for (let k = tails.length ? tails[tails.length - 1] : -1; k >= 0; k = back[k]) out.push(both[k]);
    return out.reverse();
}

// How alike: the words in common, of those the share with the same numbers, and how many of its rare texts and constants
// (a native's own number is one) stand in it.
function compare(node, words, values, known) {
    const pairs = align(node.w, words);
    let same = 0, equal = 0;
    for (let i = 0; i < pairs.length; ++i) if (pairs[i] >= 0) { ++same; if (node.v[i] === values[pairs[i]]) ++equal; }
    const shape = 2 * same / (node.w.length + words.length || 1);
    const score = shape * (0.7 + 0.3 * (same ? equal / same : 0));
    return { pairs, shape, score: node.known.length ? score * 0.75 + 0.25 * node.known.filter(x => known.has(x)).length / node.known.length : score };
}
// Of the instructions around i, how many stand the same way around j.
function around(pairs, i, m) {
    let ok = 0, all = 0;
    for (let d = -3; d <= 3; ++d) {
        if (!d) continue;
        if (i + d < 0 || i + d >= pairs.length) { if (pairs[i] + d < 0 || pairs[i] + d >= m) { ++ok; ++all; } continue; }
        ++all;
        if (pairs[i + d] === pairs[i] + d) ++ok;
    }
    return all ? ok / all : 0;
}

// The rare texts and constants a function could be known by.
const knownOf = (img, r) => { const s = new Set(); for (let i = 0; i < r.n; ++i) { if (r.constant[i]) s.add(r.constant[i]); const t = r.target[i] && textHash(img, r.target[i]); if (t) s.add(t); } return s; };
const wordsOf = r => { const n = Math.min(r.n, LONGEST), w = new Uint16Array(n), v = new Uint16Array(n); for (let i = 0; i < n; ++i) { w[i] = short(r.word[i]); v[i] = short(r.value[i]); } return { w, v }; };

// An instruction with its registers and its places on the stack; the distances to other places and the offsets of fields are
// left out. A hook is written for the registers and the stack where it stands, so those have to be the same around it.
// Fields that moved are the matter of the part's layout: it goes by the whole function.
function exact(img, rva) {
    const { b } = img, p = img.off(rva);
    if (p < 0 || !decode(b, p)) return 0;
    const base = ins.modrm < 0 ? 4 : ins.sib >= 0 ? b[p + ins.sib] & 7 : b[p + ins.modrm] & 7, frame = (base === 4 || base === 5) && !(ins.rex & 1);
    let h = 11;
    for (let i = 0; i < ins.len; ++i) h = mix(h, (ins.rip || !frame) && i >= ins.disp && i < ins.disp + ins.dispLen || ins.rel && i >= ins.imm ? 256 : b[p + i]);
    return short(h);
}
const BESIDE = 12;

// ---- Learning ----------------------------------------------------------------------------------
// wanted: [{ id, kind: 'fn' | 'fn+6' | 'code' | 'data', rva }]
// offsets: [{ id, value, from: [ids] }]: a field of what these functions return, read soon after they are called; '=id' for
// a field of what the function itself works on; '@id' for a field the native of that number uses, in the functions it calls.
export function learn(img, wanted, offsets = []) {
    const reader = makeReader(), { start, end } = img.functions;
    const grams = new Uint16Array(SIZE), constants = new Uint16Array(SIZE), texts = new Map();
    eachFunction(img, reader, (f, r) => {
        for (let i = 0; i + GRAM <= r.n; ++i) { const s = slot(gram(r.word, i)); if (grams[s] < 65535) ++grams[s]; }
        for (let i = 0; i < r.n; ++i) {
            if (r.constant[i]) { const s = slot(mix(1, r.constant[i])); if (constants[s] < 65535) ++constants[s]; }
            const t = r.target[i] && textHash(img, r.target[i]);
            if (t) texts.set(t, (texts.get(t) ?? 0) + 1);
        }
    });

    const nodes = new Map();    // start of a function -> its fingerprint
    const ids = new Map();      // address -> the id it is known by
    const names = new Map();
    const nodeAt = rva => {
        const f = functionAt(img, rva);
        if (f < 0) return null;
        if (nodes.has(start[f])) return nodes.get(start[f]);
        const r = readFunction(img, start[f], end[f], reader), { w, v } = wordsOf(r), rare = [], known = [], sole = [];
        for (let i = 0; i + GRAM <= w.length; ++i) { const h = gram(r.word, i); rare.push([grams[slot(h)], h]); }
        rare.sort((a, b) => a[0] - b[0]);
        for (let i = 0; i < w.length; ++i) {
            if (r.constant[i] && constants[slot(mix(1, r.constant[i]))] <= 3) { known.push(r.constant[i]); if (constants[slot(mix(1, r.constant[i]))] === 1) sole.push(r.constant[i]); }
            const t = r.target[i] && textHash(img, r.target[i]);
            if (t && texts.get(t) <= 3) { known.push(t); if (texts.get(t) === 1) sole.push(t); }
        }
        const node = { f, rva: start[f], w, v, grams: [...new Set(rare.filter(x => x[0] < 400).slice(0, KEEP * 2).map(x => x[1]))].slice(0, KEEP), known: [...new Set(known)].slice(0, 12), sole: sole.slice(0, 6), refs: [], own: 0, twin: 0,
            target: Array.from(r.target.subarray(0, w.length)), at: Array.from(r.at.subarray(0, w.length)), disp: Array.from(r.disp.subarray(0, w.length)) };
        nodes.set(start[f], node);
        return node;
    };
    // A function no code calls stands in a table of functions: the table is found by the code that names it.
    const slots = [], beside = [];
    const tablesWith = (set, next) => {
        const tables = img.pointersTo(set).filter(([, fn], i, all) => all.filter(x => x[1] === fn).length <= 4);
        if (!tables.length) return;
        for (const [at, fn] of tables) for (const d of [-3, -2, -1, 1, 2, 3]) {
            const other = img.pointerAt(at + d * 8);
            if (names.has(ids.get(other)) && other !== fn) beside.push([ids.get(other), -d, nameOf(fn)]);
        }
        const named = new Set(), from = new Set(tables.flatMap(([at]) => Array.from({ length: 64 }, (_, i) => at - i * 8)));
        eachFunction(img, reader, (f, r) => { for (let i = 0; i < r.n; ++i) if (from.has(r.target[i])) named.add(r.target[i]); });
        for (const [at, fn] of tables) for (let i = 0; i < 64; ++i) if (named.has(at - i * 8)) {
            slots.push([nameOf(at - i * 8), i, nameOf(fn), nearSlots(img, at, reader)]);
            nodeAt(fn).keep = true;
            next.add(at - i * 8);
            break;
        }
    };
    const nameOf = rva => { if (!ids.has(rva)) ids.set(rva, 'f' + (names.size + ids.size)); return ids.get(rva); };
    for (const x of wanted) { ids.set(x.rva, x.id); names.set(x.id, x); }
    for (const x of wanted) if (x.kind !== 'data') { if (!nodeAt(x.rva)) throw new Error(`${x.id}: no function at its address`); }

    // Who names each address: first the wanted ones, then once more the functions that point at them but are like others.
    let looking = new Set(wanted.map(x => x.rva)), looked = new Set();
    // The instructions that use a field: [start of the function, which instruction].
    const uses = new Map(offsets.map(x => [x.id, []]));
    {
        const after = new Map();
        const natives = new Map(offsets.flatMap(x => x.from).filter(id => id[0] === '@').map(id => {
            const n = BigInt('0x' + id.slice(1));
            return [(mix(mix(0x77, Number(n & 0xFFFFFFFFn) | 0), Number(n >> 32n) | 0) | 1) >>> 0, id];
        })), handlers = new Map();
        eachFunction(img, reader, (f, r) => { for (let i = 0; i < r.n; ++i) if (r.constant[i] && natives.has(r.constant[i])) { const id = natives.get(r.constant[i]); handlers.set(id, [...(handlers.get(id) ?? []), start[f]]); } });
        for (const x of offsets) for (const id of x.from) {
            if (id[0] === '@') { for (const u of usedBelow(img, handlers.get(id), x.value, reader)) uses.get(x.id).push(u); continue; }
            const w = names.get(id.replace('=', ''));
            if (!w) throw new Error(`${x.id}: ${id} is not in the list of addresses`);
            if (id[0] === '=') { const n = nodeAt(w.rva); n.disp.forEach((d, i) => { if (d === x.value) uses.get(x.id).push([n.rva, i]); }); }
            else after.set(w.rva, [...(after.get(w.rva) ?? []), x]);
        }
        eachFunction(img, reader, (f, r) => {
            for (let i = 0; i < r.n; ++i) {
                const list = after.get(r.target[i]);
                if (!list) continue;
                for (let j = i + 1; j < Math.min(r.n, i + 30); ++j) for (const x of list) if (r.disp[j] === x.value) uses.get(x.id).push([start[f], j]);
            }
        });
        const some = new Map([...uses].map(([id, list]) => {
            const at = [...new Set(list.map(x => x[0]))];
            return [id, at.filter((_, i) => i % Math.ceil(at.length / 60) === 0)];
        }));
        measure(img, [...some.values()].flat().map(nodeAt), reader);
        for (const [id, list] of uses) {
            const few = some.get(id);
            const best = new Set(few.sort((a, b) => worth(nodeAt(b)) - worth(nodeAt(a))).slice(0, WITNESSES));
            for (const rva of best) { nodeAt(rva).keep = true; if (!sureOf(nodeAt(rva))) { nameOf(rva); looking.add(rva); } }  // one like others is known by its callers
            uses.set(id, list.filter(x => best.has(x[0])));
        }
    }
    for (let round = 0; round < 4 && looking.size; ++round) {
        const found = new Map([...looking].map(r => [r, []]));
        eachFunction(img, reader, (f, r) => {
            let seen = null;
            const n = Math.min(r.n, LONGEST);
            for (let i = 0; i < n; ++i) if (r.target[i] && looking.has(r.target[i])) {
                if (r.target[i] >= start[f] && r.target[i] < end[f]) continue;
                (seen ??= new Set()).add(r.target[i]);
            }
            if (seen) for (const t of seen) found.get(t).push([f, r.n]);
        });
        for (const r of looking) looked.add(r);
        const next = new Set(), alone = new Set();
        const pick = [];
        for (const [rva, from] of found) {
            const step = Math.max(1, Math.floor(from.length / 60));
            pick.push([rva, from.filter((_, i) => i % step === 0).slice(0, 80)]);
        }
        measure(img, pick.flatMap(([, from]) => from.map(([f]) => nodeAt(start[f]))), reader);
        for (const [rva, from] of pick) {
            const good = from.map(([f]) => nodes.get(start[f])).sort((a, b) => worth(b) - worth(a));
            for (const n of good.slice(0, WITNESSES)) n.keep = true;
            const sure = good.slice(0, WITNESSES).filter(sureOf).length;
            if (sure < 2 && round < 3 && functionAt(img, rva) >= 0 && start[functionAt(img, rva)] === rva) alone.add(rva);
            if (sure < 3 && round < 3) for (const n of good.slice(0, 5)) if (!looked.has(n.rva) && !sureOf(n)) { nameOf(n.rva); next.add(n.rva); }
        }
        if (alone.size) tablesWith(alone, next);
        looking = new Set([...next].filter(x => !looked.has(x)));
    }
    for (const x of wanted) if (x.kind !== 'data') nodeAt(x.rva).keep = true;
    measure(img, [...nodes.values()].filter(n => n.keep), reader);

    const out = [];
    for (const n of nodes.values()) {
        if (!n.keep) continue;
        const refs = [];
        for (let i = 0; i < n.w.length; ++i) {
            const id = n.target[i] && ids.get(n.target[i]);
            if (id && !(n.target[i] >= start[n.f] && n.target[i] < end[n.f])) refs.push([i, id]);
        }
        const marks = [];
        for (const x of wanted) if (x.kind === 'code' && x.rva >= n.rva && x.rva < end[n.f]) {
            const i = n.at.indexOf(x.rva);
            if (i < 0) throw new Error(`${x.id}: no instruction begins at its address`);
            marks.push([i, x.id, n.at.slice(Math.max(0, i - BESIDE), i + BESIDE + 1).map(a => exact(img, a))]);
        }
        const fields = [];
        for (const [id, list] of uses) for (const i of new Set(list.filter(x => x[0] === n.rva).map(x => x[1]))) fields.push([i, id]);
        // Every field that is read or written in a function of the list, or soon after one of them was called: whether the
        // structures still look the same is judged by these.
        const reads = [], own = names.get(ids.get(n.rva));
        for (let i = 0, by = own?.kind.startsWith('fn') ? own.id : '', till = by ? Infinity : -1; i < n.w.length; ++i) {
            const id = n.target[i] && ids.get(n.target[i]);
            if (!own && id && names.get(id)?.kind.startsWith('fn')) { by = id; till = i + 30; }
            if (i <= till && n.disp[i] > 0 && n.disp[i] < 0x10000) reads.push([i, n.disp[i], by]);
        }
        // A hook's place in a function that is not of the list: the fields around it.
        if (!own) for (const [at, id] of marks) for (let i = Math.max(0, at - 30); i < Math.min(n.w.length, at + 30); ++i) if (n.disp[i] > 0 && n.disp[i] < 0x10000) reads.push([i, n.disp[i], id]);
        out.push({ id: ids.get(n.rva) ?? 'w' + out.length, words: Array.from(n.w), values: Array.from(n.v), grams: n.grams, known: n.known, sole: n.sole, twin: Math.round(n.twin * 1000) / 1000, refs, marks, fields, reads });
    }
    return { nodes: out, slots, beside, wanted: wanted.map(({ id, kind }) => ({ id, kind })), offsets: offsets.map(({ id }) => ({ id, uses: new Set(uses.get(id).map(x => x[0])).size })) };
}
const sureOf = n => n.own - n.twin > 0.12 && n.w.length >= 10;
const worth = n => (n.own - n.twin) * 2 + Math.min(n.w.length, 80) / 160 + (n.known.length ? 0.4 : 0) - (n.w.length > 700 ? 0.5 : 0);

// The nearest functions below a native that use a field: [start of the function, which instruction].
function usedBelow(img, roots = [], value, reader) {
    const { start, end } = img.functions, seen = new Set(roots), out = [];
    for (let depth = 0, now = roots; depth < 4 && !out.length; ++depth) {
        const next = [];
        for (const rva of now) {
            const f = rva ? functionAt(img, rva) : -1;
            if (f < 0 || start[f] !== rva) continue;
            const r = readFunction(img, rva, end[f], reader);
            for (let i = 0; i < r.n; ++i) {
                if (r.disp[i] === value) out.push([rva, i]);
                if (r.target[i] && r.n < 400 && !seen.has(r.target[i])) { seen.add(r.target[i]); next.push(r.target[i]); }
            }
        }
        now = next;
    }
    return out;
}

// What the functions around a slot of a table look like: seven numbers, 0 where there is none.
function nearSlots(img, at, reader) {
    const { start, end } = img.functions, out = [];
    for (let i = -3; i <= 3; ++i) {
        const p = img.pointerAt(at + i * 8), f = p ? functionAt(img, p) : -1;
        if (f < 0 || start[f] !== p) { out.push(0); continue; }
        const { w } = wordsOf(readFunction(img, start[f], end[f], reader));
        let h = 3;
        for (const x of w) h = mix(h, x);
        out.push(short(h) | 1);
    }
    return out;
}

// How well each node is known in its own exe: its own score and the best of any other function.
function measure(img, nodes, reader) {
    nodes = [...new Set(nodes)].filter(n => !n.own);
    if (!nodes.length) return;
    const found = candidates(img, nodes, reader);
    nodes.forEach((n, k) => {
        n.own = 1; n.twin = 0;
        for (const c of found[k]) if (c.f !== n.f) n.twin = Math.max(n.twin, c.score);
        if (!n.grams.length && !n.known.length) n.twin = 1;
    });
}

// ---- Looking for the fingerprints ----------------------------------------------------------------
// The functions that are most like each node, best first.
function candidates(img, nodes, reader, most = 8, holders = new Map()) {
    const table = new Map(), filter = new Uint8Array(SIZE);
    const add = (h, k, weight) => { filter[slot(h)] = 1; if (!table.has(h)) table.set(h, []); table.get(h).push([k, weight]); };
    for (const n of nodes) for (const c of n.sole ?? []) holders.set(c, []);
    nodes.forEach((n, k) => { for (const g of n.grams) add(g, k, 1); for (const c of n.known) add(mix(9, c), k, 8); });
    const best = nodes.map(() => []), hits = new Float32Array(nodes.length);
    eachFunction(img, reader, (f, r) => {
        const touched = [], seen = new Set();
        const look = h => {
            if (!filter[slot(h)] || seen.has(h)) return;
            const list = table.get(h);
            if (!list) return;
            seen.add(h);
            for (const [k, weight] of list) { if (!hits[k]) touched.push(k); hits[k] += weight; }
        };
        for (let i = 0; i + GRAM <= r.n; ++i) look(gram(r.word, i));
        for (let i = 0; i < r.n; ++i) {
            if (r.constant[i]) { look(mix(9, r.constant[i])); const h = holders.get(r.constant[i]); if (h && h.at(-1) !== f) h.push(f); }
            const t = r.target[i] && textHash(img, r.target[i]);
            if (t) { look(mix(9, t)); const h = holders.get(t); if (h && h.at(-1) !== f) h.push(f); }
        }
        for (const k of touched) {
            const n = nodes[k], score = hits[k] / (n.grams.length + 8 * n.known.length) - Math.abs(r.n - n.w.length) / (r.n + n.w.length) * 0.3, list = best[k];
            hits[k] = 0;
            if (list.length < most || score > list[list.length - 1][1]) {
                let i = list.length;
                while (i && list[i - 1][1] < score) --i;
                list.splice(i, 0, [f, score]);
                if (list.length > most) list.pop();
            }
        }
    });
    const { start, end } = img.functions;
    return best.map((list, k) => list.map(([f]) => {
        const { w, v } = wordsOf(readFunction(img, start[f], end[f], reader));
        return { f, ...compare(nodes[k], w, v, nodes[k].known.length ? knownOf(img, reader) : null) };
    }).sort((a, b) => b.score - a.score));
}

// The addresses in this exe: { id: { rva, how, by, state } } with state found | ambiguous | missing.
export function find(img, prints) {
    const reader = makeReader(), { start, end } = img.functions, kinds = new Map(prints.wanted.map(x => [x.id, x.kind]));
    const nodes = prints.nodes.map(n => ({ ...n, w: n.words, v: n.values }));
    const holders = new Map(), near = candidates(img, nodes, reader, 8, holders), byId = new Map(nodes.map((n, k) => [n.id, k]));
    const settled = new Array(nodes.length).fill(null);   // { f, score, pairs, how }
    nodes.forEach((n, k) => {
        const [a, b] = near[k];
        // A constant or a text that stood in this function alone, and stands in one alone here: a native's own number.
        const only = new Set((n.sole ?? []).map(c => holders.get(c)).filter(h => h.length === 1).map(h => h[0]));
        if (only.size === 1) {
            const f = [...only][0], { w, v } = wordsOf(readFunction(img, start[f], end[f], reader)), c = compare(n, w, v, knownOf(img, reader));
            if (c.shape >= 0.45) { settled[k] = { f, ...c, lead: 1, how: 'its own code', sole: true }; return; }
        }
        if (!a || a.score < 0.55 || a.shape < 0.6 || n.words.length < 8) return;
        const second = Math.max(b ? b.score : 0, 0), lead = a.score - second;
        // Better than anything else here by a clear lead (the shorter the function, the clearer), and better than the function's likes were at home.
        if (lead >= 0.07 + Math.max(0, 24 - n.words.length) / 24 * 0.2 && a.score >= Math.min(n.twin + 0.03, 0.97)) settled[k] = { ...a, lead, how: 'its own code' };
    });
    // Two fingerprints on one function: only one of them can be right.
    const claim = () => {
        const by = new Map();
        settled.forEach((s, k) => { if (s) by.set(s.f, [...(by.get(s.f) ?? []), k]); });
        for (const list of by.values()) if (list.length > 1) {
            list.sort((a, b) => settled[b].score - settled[a].score);
            const clear = settled[list[0]].score - settled[list[1]].score > 0.1;
            list.forEach((k, i) => { if (i || !clear) settled[k] = null; });
        }
    };
    claim();

    const read = f => readFunction(img, start[f], end[f], reader);
    let votes;
    const vote = (id, rva, w, k) => {
        if (!votes.has(id)) votes.set(id, new Map());
        const v = votes.get(id), x = v.get(rva) ?? { rva, w: 0, n: 0, from: [] };
        x.w += w; ++x.n; x.from.push(k); v.set(rva, x);
    };
    const count = () => {
        votes = new Map();
        nodes.forEach((n, k) => {
            const s = settled[k];
            if (!s || !n.refs.length) return;
            const r = read(s.f), m = Math.min(r.n, LONGEST), seen = new Map();
            for (const [i, id] of n.refs) {
                const j = s.pairs[i];
                if (j < 0) continue;
                const c = around(s.pairs, i, m);
                if (c < 0.5 || !r.target[j]) continue;
                const key = id + ' ' + r.target[j], w = s.score * (0.4 + 0.6 * c);
                if (!(seen.get(key)?.w >= w)) seen.set(key, { id, rva: r.target[j], w });
            }
            for (const { id, rva, w } of seen.values()) vote(id, rva, w, k);
        });
        // The neighbour of a known function in such a table.
        for (const [id, d, to] of prints.beside ?? []) {
            const s = settled[byId.get(id)], n = nodes[byId.get(to)];
            if (!s || !n) continue;
            const at = new Set(img.pointersTo(new Set([start[s.f]])).map(([p]) => img.pointerAt(p + d * 8)));
            for (const rva of at) {
                const f = rva ? functionAt(img, rva) : -1;
                if (f < 0 || start[f] !== rva) continue;
                const { w, v } = wordsOf(read(f)), c = compare(n, w, v, n.known.length ? knownOf(img, reader) : null);
                if (c.score > 0.75) vote(to, rva, c.score, -1);
            }
        }
        // The tables of functions: a slot may have moved up or down in it, so the function has to look right too.
        for (const [table, i, id, round] of prints.slots ?? []) {
            const t = verdict(table), n = nodes[byId.get(id)];
            if (!t?.clear || !n) continue;
            const like = [];
            for (let d = -6; d <= 6; ++d) {
                const at = i + d < 0 ? 0 : img.pointerAt(t.rva + (i + d) * 8), f = at ? functionAt(img, at) : -1;
                if (f < 0 || start[f] !== at) continue;
                const { w, v } = wordsOf(read(f)), c = compare(n, w, v, n.known.length ? knownOf(img, reader) : null);
                const now = nearSlots(img, t.rva + (i + d) * 8, reader);
                like.push({ at, d: Math.abs(d), score: c.score * 0.7 + 0.3 * now.filter((x, q) => x === round[q]).length / 7 });
            }
            like.sort((a, b) => b.score - a.score || a.d - b.d);
            const [a, b] = like;
            if (a && a.score > 0.7 && (!b || a.score - b.score > 0.06 || a.at === b.at)) vote(id, a.at, 0.5 + a.score / 2, -1);
        }
    };
    // What the votes for an address say: the first when it is clear, else why it is not.
    const verdict = id => {
        const v = votes.get(id);
        if (!v) return null;
        const list = [...v.values()].sort((a, b) => b.w - a.w), sum = list.reduce((s, x) => s + x.w, 0), top = list[0];
        return { ...top, share: top.w / sum, clear: top.w / sum >= 0.75 && (top.n >= 2 || top.w >= 0.8), others: list.slice(1).map(x => x.rva) };
    };
    // A function that everything points at is known, though its own code may be like others': then it can point on.
    for (let round = 0; round < 6; ++round) {
        count();
        let changed = false;
        nodes.forEach((n, k) => {
            const v = verdict(n.id);
            if (!v || !v.clear) return;
            const f = functionAt(img, v.rva), s = settled[k];
            if (f < 0 || start[f] !== v.rva) return;
            if (s && s.f === f) return;
            if (s && s.score >= 0.8 && v.n < 3) return;
            const { w, v: values } = wordsOf(read(f)), c = compare(n, w, values, n.known.length ? knownOf(img, reader) : null);
            if (c.shape < 0.5) return;
            settled[k] = { f, ...c, lead: 0, how: 'what calls it' };
            changed = true;
        });
        if (!changed) break;
    }
    claim();
    count();

    const out = {}, fields = new Map(), layout = {};
    nodes.forEach((n, k) => {
        const s = settled[k];
        if (!s) return;
        const r = read(s.f), m = Math.min(r.n, LONGEST);
        for (const [i, id, near] of n.marks) {
            const j = s.pairs[i], c = j < 0 ? 0 : around(s.pairs, i, m);
            const from = Math.max(0, i - BESIDE), same = j >= 0 && near.every((h, q) => s.pairs[from + q] === j - i + from + q && exact(img, r.at[s.pairs[from + q]]) === h);
            if (c >= 0.8 && !same) out[id] = { state: 'missing', why: `the code around it is not the same (it would be at 0x${r.at[j].toString(16)}): a hook there has to be written again` };
            else if (c >= 0.8) out[id] = { state: 'found', rva: r.at[j], how: 'its place in a function that was found', by: 1 };
            else out[id] = { state: 'missing', why: 'the function was found, but this place in it is different' };
        }
        for (const [i, disp, id] of n.reads) {
            const j = s.pairs[i];
            if (j < 0 || around(s.pairs, i, m) < 0.5) continue;
            const x = layout[id] ??= { same: 0, moved: 0 };
            if (r.disp[j] === disp) ++x.same; else ++x.moved;
        }
        for (const [i, id] of n.fields) {
            const j = s.pairs[i];
            if (j < 0 || r.disp[j] < 0) continue;
            const c = around(s.pairs, i, m);
            if (c < 0.5) continue;
            if (!fields.has(id)) fields.set(id, new Map());
            const v = fields.get(id);
            v.set(r.disp[j], (v.get(r.disp[j]) ?? 0) + (c > 0.8 && s.shape > 0.92 ? 1 : 0.5));   // one use is enough only in a function that is hardly changed
        }
    });
    for (const { id, kind } of prints.wanted) {
        if (out[id]) continue;
        const v = verdict(id), k = byId.get(id), s = k === undefined ? null : settled[k];
        if (kindOf(kind) === 'code') { out[id] = { state: 'missing', why: 'the function it stands in was not found' }; continue; }
        if (kindOf(kind) === 'fn') {
            const own = s ? start[s.f] : 0;
            if (own && v && v.clear && v.rva !== own) out[id] = { state: 'ambiguous', why: 'its own code and what calls it do not agree', candidates: [own, v.rva] };
            else if (own && v && v.rva !== own) out[id] = { state: 'ambiguous', why: 'some of what calls it says otherwise', candidates: [own, v.rva] };
            else if (own && s.how === 'its own code' && (v || s.sole || s.score >= 0.7 && s.lead >= 0.12 && nodes[k].words.length >= 20)) out[id] = { state: 'found', rva: own, how: v?.rva === own ? 'its own code and what calls it' : 'its own code', by: 1 + (v?.rva === own ? v.n : 0), alike: s.shape };
            else if (own && v?.rva === own && v.clear) out[id] = { state: 'found', rva: own, how: s.how === 'its own code' ? 'its own code and what calls it' : s.how, by: v.n, alike: s.shape };
            else if (v || near[k]?.length) out[id] = { state: 'ambiguous', why: v ? 'what calls it does not agree' : 'more than one function looks like it', candidates: (v ? [v.rva, ...v.others] : near[k].slice(0, 4).map(c => start[c.f])).slice(0, 6) };
            else out[id] = { state: 'missing', why: 'nothing looks like it and nothing known calls it' };
        } else if (v?.clear) out[id] = { state: 'found', rva: v.rva, how: 'the code that uses it', by: v.n };
        else if (v) out[id] = { state: 'ambiguous', why: 'the code that uses it does not agree', candidates: [v.rva, ...v.others].slice(0, 6) };
        else out[id] = { state: 'missing', why: 'none of the code that uses it was found' };
    }
    // One place cannot be two things.
    const taken = new Map();
    for (const [id, x] of Object.entries(out)) if (x.state === 'found') taken.set(x.rva, [...(taken.get(x.rva) ?? []), id]);
    for (const list of taken.values()) if (list.length > 1) for (const id of list) out[id] = { state: 'ambiguous', why: `found where ${list.filter(x => x !== id).join(', ')} was found too`, candidates: [out[id].rva] };
    const offsets = {};
    for (const { id } of prints.offsets) {
        const v = [...(fields.get(id) ?? [])].sort((a, b) => b[1] - a[1]), sum = v.reduce((s, x) => s + x[1], 0);
        offsets[id] = !v.length ? { state: 'missing', why: 'no instruction that uses it was found' }
            : v.length === 1 && v[0][1] >= 1 || v[0][1] / sum >= 0.8 && v[0][1] >= 4 ? { state: 'found', value: v[0][0], by: Math.round(v[0][1]) }
                : { state: 'ambiguous', why: 'the instructions that use it do not agree', candidates: v.map(x => x[0]) };
    }
    return { addresses: out, offsets, layout, known: settled.filter(Boolean).length, nodes: nodes.length };
}
