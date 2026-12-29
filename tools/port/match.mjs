// Finds the addresses Auteur uses in an exe, from fingerprints: what the code around each address looks like, with every
// address, register and stack distance left out. learn() makes the fingerprints from a build whose addresses are known;
// find() uses nothing but them. An address is taken only when what points at it agrees; anything else is reported.
import { readFunction, makeReader, functionAt, textHash, mix } from './image.mjs';
import { decode, ins } from './x86.mjs';
import { follow, writes, stackUse } from './follow.mjs';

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
// left out. Fields that moved are the matter of the part's layout: it goes by the whole function.
function exact(img, rva) {
    const { b } = img, p = img.off(rva);
    if (p < 0 || !decode(b, p)) return 0;
    const base = ins.modrm < 0 ? 4 : ins.sib >= 0 ? b[p + ins.sib] & 7 : b[p + ins.modrm] & 7, frame = (base === 4 || base === 5) && !(ins.rex & 1);
    let h = 11;
    for (let i = 0; i < ins.len; ++i) h = mix(h, (ins.rip || !frame) && i >= ins.disp && i < ins.disp + ins.dispLen || ins.rel && i >= ins.imm ? 256 : b[p + i]);
    return short(h);
}
// What a jump written at a place relies on, and nothing else (needs.h, HOOK): the instructions there, the one that last set
// each register the jump's own code reads, and how the stretch of the stack it uses was filled since the stack was last set up.
const REGISTERS = ['rax', 'rcx', 'rdx', 'rbx', 'rsp', 'rbp', 'rsi', 'rdi', 'r8', 'r9', 'r10', 'r11', 'r12', 'r13', 'r14', 'r15'];
const PLAIN = { count: 1, registers: [], from: 0, to: 0 };
function reliesOn(img, at, i, n, hook) {
    const there = [], set = [], stack = [];
    for (let k = i; k < Math.min(n, i + hook.count); ++k) there.push(exact(img, at[k]));
    for (const name of hook.registers) {
        const r = REGISTERS.indexOf(name);
        let k = i - 1;
        while (k >= 0 && !writes(img, at[k], r)) --k;
        set.push([k, k < 0 ? 0 : exact(img, at[k])]);
    }
    if (hook.to) for (let k = i - 1; k >= 0; --k) {
        const u = stackUse(img, at[k]);
        if (u.sets) { stack.push(u.word); break; }
        if (u.from >= hook.from && u.from < hook.to) stack.push(u.word);
    }
    return { there, set, stack };
}

// ---- Learning ----------------------------------------------------------------------------------
// wanted: [{ id, kind: 'fn' | 'fn+6' | 'code' | 'data', rva }]
// offsets: [{ id, value, from: [ids] }]: a field of what these functions return, read soon after they are called; '=id' for
// a field of what the function itself works on; '@id' for a field the native of that number uses, in the functions it calls.
// shapes: data whose part has no function of the list to judge its structures by: the code that works on it has to have the same numbers.
export function learn(img, wanted, offsets = [], hooks = [], shapes = []) {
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
            slots.push([nameOf(at - i * 8), i, nameOf(fn), [-3, -2, -1, 1, 2, 3].map(d => { const o = img.pointerAt(at + d * 8), g = o ? functionAt(img, o) : -1; if (g < 0 || start[g] !== o) return null; nodeAt(o).keep = true; return nameOf(o); })]);
            nodeAt(fn).keep = true;
            next.add(at - i * 8);
            break;
        }
    };
    const nameOf = rva => { if (!ids.has(rva)) ids.set(rva, 'f' + (names.size + ids.size)); return ids.get(rva); };
    const same = [];            // [id, id]: two names of one address
    for (const x of wanted) { if (ids.has(x.rva)) same.push([x.id, ids.get(x.rva)]); else ids.set(x.rva, x.id); names.set(x.id, x); }
    for (const x of wanted) if (x.kind !== 'data') { if (!nodeAt(x.rva)) throw new Error(`${x.id}: no function at its address`); }

    // Who names each address: first the wanted ones, then once more the functions that point at them but are like others.
    let looking = new Set(wanted.map(x => x.rva)), looked = new Set();
    const users = new Map();    // address -> how many functions name it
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
            if (id === 'live') continue;  // no code tells it: read in the running game
            const w = names.get(id.replace('=', ''));
            if (!w) continue;  // not found in the build that is learned from
            if (id[0] === '=') { const n = nodeAt(w.rva); n.disp.forEach((d, i) => { if (d === x.value) uses.get(x.id).push([n.rva, i]); }); }
            else after.set(w.rva, [...(after.get(w.rva) ?? []), x]);
        }
        // Where a pointer such a function gave back, or was given itself, is read at the field's offset. The number alone says
        // nothing: other structures have a field there too. A read that begins before the field and covers it counts when there
        // is none of the field alone. A field known this way needs no other witness.
        const sure = new Map(), over = new Map(), given = new Map([...after.keys()].map(rva => [rva, ids.get(rva)])), byName = new Map([...after].map(([rva, list]) => [ids.get(rva), list]));
        const note = (list, f) => (p, name, d, size, plus) => {
            if (plus) return;  // the instruction does not have the field's offset in it
            for (const x of list(name) ?? []) if (x.value >= d && x.value < d + size) { const to = x.value === d ? sure : over; to.set(x.id, [...(to.get(x.id) ?? []), [f, p, x.value - d]]); }
        };
        for (let f = 0; f < start.length; ++f) follow(img, start[f], end[f], t => given.get(t), note(name => byName.get(name.replace(/>+$/, '')), start[f]));
        for (const x of offsets) for (const id of x.from) if (id[0] === '=' && names.has(id.slice(1))) {
            const n = nodeAt(names.get(id.slice(1)).rva);
            follow(img, n.rva, end[n.f], () => null, note(name => name.startsWith('arg') ? [x] : null, n.rva), { args: true });
        }
        for (const { id } of offsets) if (sure.has(id) || over.has(id)) uses.set(id, (sure.get(id) ?? over.get(id)).map(([f, p, plus]) => [f, nodeAt(f).at.indexOf(p), plus]).filter(x => x[1] >= 0));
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
        for (const [rva, from] of found) users.set(rva, from.length);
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

    const rvaOf = new Map([...ids].map(([rva, id]) => [id, rva])), wantedAt = id => rvaOf.get(id);
    const out = [];
    for (const n of nodes.values()) {
        if (!n.keep) continue;
        const refs = [];
        for (let i = 0; i < n.w.length; ++i) {
            const id = n.target[i] && ids.get(n.target[i]);
            if (id && !(n.target[i] >= start[n.f] && n.target[i] < end[n.f])) refs.push([i, id]);
        }
        const about = [...new Set(refs.map(x => x[1]).filter(id => shapes.includes(id)))], numbers = about.length > 1 || about.length && users.get(rvaOf.get(about[0])) <= 30 ? about : [];
        const marks = [];
        for (const x of wanted) if (x.kind === 'code' && x.rva >= n.rva && x.rva < end[n.f]) {
            const i = n.at.indexOf(x.rva);
            if (i < 0) throw new Error(`${x.id}: no instruction begins at its address`);
            const hook = hooks.find(h => h.id === x.id) ?? PLAIN, needs = reliesOn(img, n.at, i, n.w.length, hook);
            marks.push([i, x.id, { ...hook, ...needs, lone: onlyPlace(img, n.at, n.w.length, needs.there) }]);
        }
        const fields = [];
        for (const [id, list] of uses) for (const [i, plus] of new Map(list.filter(x => x[0] === n.rva).map(x => [x[1], x[2] ?? 0]))) fields.push([i, id, plus]);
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
        out.push({ id: ids.get(n.rva) ?? 'w' + out.length, words: Array.from(n.w), values: Array.from(n.v), grams: n.grams, known: n.known, sole: n.sole, twin: Math.round(n.twin * 1000) / 1000, refs, marks, fields, reads, ...(numbers.length ? { numbers } : {}) });
    }
    // How alike the next best row of functions is at home: its twin.
    {
        const list = out.map(n => ({ ...n, w: n.words, v: n.values })), at = new Map(out.map((n, k) => [n.id, k])), kept = new Map();
        const alike = (k, f) => {
            const key = k * 2 ** 20 + f;
            if (!kept.has(key)) { const { w, v } = wordsOf(readFunction(img, start[f], end[f], reader)); kept.set(key, compare(list[k], w, v, list[k].known.length ? knownOf(img, reader) : null).score); }
            return kept.get(key);
        };
        const found = rowsLike(img, slots, at, candidates(img, list, reader), alike);
        slots.forEach((slot, x) => {   // seen from this row, and from every other row that found this one
            const me = wantedAt(slot[2]), twin = [found[x].find(c => c.rva !== me)?.score ?? 0, ...found.map((like, y) => wantedAt(slots[y][2]) === me ? 0 : like.find(c => c.rva === me)?.score ?? 0)];
            slot.push(Math.round(Math.max(...twin) * 1000) / 1000);
        });
    }
    return { nodes: out, slots, beside, same, wanted: wanted.map(({ id, kind }) => ({ id, kind })), offsets: offsets.map(({ id }) => ({ id, uses: new Set(uses.get(id).map(x => x[0])).size })) };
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

// Do these instructions stand once in the function?
function onlyPlace(img, at, n, there) {
    let seen = 0;
    for (let i = 0; i + there.length <= n; ++i) if (there.every((h, k) => exact(img, at[i + k]) === h)) ++seen;
    return seen === 1;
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

// A function in a table is told from its likes by the ones beside it. For each learned row of seven the rows of this exe most
// like it, wherever they stand, best first: [{ p: where the middle one is kept, rva: the function, score }].
const STEPS = [-3, -2, -1, 0, 1, 2, 3];
function rowsLike(img, slots, byId, near, alike) {
    const { start } = img.functions, wanted = new Set(), at = new Map();
    const rows = slots.map(([, , id, round]) => [...round.slice(0, 3), id, ...round.slice(3)].map(x => x === null ? -1 : byId.get(x) ?? -1));
    for (const row of rows) for (const k of row) if (k >= 0) for (const c of near[k]) if (c.score > 0.5) wanted.add(start[c.f]);
    for (const [p, fn] of img.pointersTo(wanted)) at.set(fn, [...(at.get(fn) ?? []), p]);
    return rows.map(row => {
        const places = new Set(), like = [];
        row.forEach((k, q) => { if (k >= 0) for (const c of near[k]) if (c.score > 0.5) for (const p of (at.get(start[c.f]) ?? []).slice(0, 40)) places.add(p - STEPS[q] * 8); });
        for (const p of places) {
            let sum = 0, n = 0;
            row.forEach((k, q) => { if (k < 0) return; ++n; const to = img.pointerAt(p + STEPS[q] * 8), f = to ? functionAt(img, to) : -1; if (f >= 0 && start[f] === to) sum += alike(k, f); });
            const rva = img.pointerAt(p), f = rva ? functionAt(img, rva) : -1;
            if (n >= 4 && f >= 0 && start[f] === rva) like.push({ p, rva, score: sum / n });
        }
        return like.sort((a, b) => b.score - a.score);
    });
}
// What the rows say: [{ id, rva, w }], also of the table itself when code names the place it would begin at. A row that has a
// twin at home tells nothing, unless this one is more like it than that twin was.
function rowsOfTables(img, slots, byId, near, alike) {
    const out = [], begins = new Map();
    rowsLike(img, slots, byId, near, alike).forEach((like, x) => {
        const [table, i, id, , twin = 1] = slots[x], [a, next] = like, other = like.find(c => c.rva !== a.rva);
        if (!a || a.score < 0.7 || a.score < twin + 0.05) return;
        if (!other || a.score - other.score > 0.05) out.push({ id, rva: a.rva, w: 0.5 + a.score / 2 });
        if (!next || a.score - next.score > 0.05) begins.set(a.p - i * 8, { id: table, w: 0.5 + a.score / 2 });
    });
    if (begins.size) {
        const named = new Set();
        eachFunction(img, makeReader(), (f, r) => { for (let i = 0; i < r.n; ++i) if (begins.has(r.target[i])) named.add(r.target[i]); });
        for (const rva of named) out.push({ ...begins.get(rva), rva });
    }
    return out;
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
        if (!a || a.score < 0.55 || a.shape < 0.6 || n.words.length < 8 || n.twin > 0.92) return;  // one that has a twin at home is told apart by its callers only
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

    const read = f => readFunction(img, start[f], end[f], reader), kept = new Map();
    const alike = (n, f) => {
        const key = n.id + ' ' + f;
        if (!kept.has(key)) { const { w, v } = wordsOf(read(f)); kept.set(key, compare(n, w, v, n.known.length ? knownOf(img, reader) : null).score); }
        return kept.get(key);
    };
    const rows = rowsOfTables(img, prints.slots ?? [], byId, near, (k, f) => alike(nodes[k], f));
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
        for (const { id, rva, w } of rows) vote(id, rva, w, -1);
        // The tables of functions: a slot may have moved up or down in it, so the function has to look right too.
        for (const [table, i, id, round] of prints.slots ?? []) {
            const t = verdict(table), n = nodes[byId.get(id)];
            if (!t?.clear || !n) continue;
            const like = [];
            for (let d = -6; d <= 6; ++d) {
                const at = i + d < 0 ? 0 : img.pointerAt(t.rva + (i + d) * 8), f = at ? functionAt(img, at) : -1;
                if (f < 0 || start[f] !== at) continue;
                const { w, v } = wordsOf(read(f)), c = compare(n, w, v, n.known.length ? knownOf(img, reader) : null);
                // And so do the functions beside it.
                const beside = round.map((to, q) => { if (!to) return null; const o = img.pointerAt(t.rva + (i + d + [-3, -2, -1, 1, 2, 3][q]) * 8), g = o ? functionAt(img, o) : -1; return g < 0 || start[g] !== o ? 0 : alike(nodes[byId.get(to)], g); }).filter(x => x !== null);
                like.push({ at, d: Math.abs(d), score: c.score * 0.5 + 0.5 * (beside.length ? beside.reduce((a, b) => a + b, 0) / beside.length : 0) });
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
            if (!v) return;
            const f = functionAt(img, v.rva), s = settled[k], best = near[k][0];
            if (f < 0 || start[f] !== v.rva) return;
            // Two weak signs that know nothing of each other: all that point at it say so, and nothing in the exe is more like it.
            if (!v.clear && !(v.share === 1 && v.w >= 0.4 && best?.f === f && best.score >= 0.6 && best.score > (near[k][1]?.score ?? 0))) return;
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
    const sureAt = id => { const v = verdict(id), k = byId.get(id), own = k === undefined || !settled[k] ? 0 : start[settled[k].f]; return v?.clear && (!own || own === v.rva) ? v.rva : own && settled[k].lead >= 0.12 ? own : 0; };
    nodes.forEach((n, k) => {
        const s = settled[k];
        if (!s) return;
        const r = read(s.f), m = Math.min(r.n, LONGEST);
        for (const [i, id, need] of n.marks) {
            const j = s.pairs[i], at = Array.from(r.at.subarray(0, m)), now = j < 0 ? null : reliesOn(img, at, j, m, need);
            const leads = j < 0 ? null : n.refs.find(x => x[0] === i)?.[1], goes = leads && sureAt(leads);
            // It is the place when it leads where it did, or when nothing else in the function looks like it, and its surroundings agree.
            const placed = j >= 0 && (goes ? goes === r.target[j] : around(s.pairs, i, m) >= (need.lone && onlyPlace(img, at, m, need.there) ? 0.5 : 0.8));
            const works = placed && need.there.every((h, k) => now.there[k] === h) && need.set.every(([k, h], q) => now.set[q][1] === h && (k < 0 ? now.set[q][0] < 0 : s.pairs[k] === now.set[q][0]))
                && now.stack.length === need.stack.length && need.stack.every((h, k) => now.stack[k] === h);
            if (works) out[id] = { state: 'found', rva: r.at[j], how: goes ? 'its place in a function that was found, and where it leads' : 'its place in a function that was found', by: 1 };
            else if (placed) out[id] = { state: 'missing', why: `what a hook there relies on is not the same (it would be at 0x${r.at[j].toString(16)}): the hook has to be written again` };
            else out[id] = { state: 'missing', why: 'the function was found, but this place in it is different' };
        }
        for (const [i, disp, id] of n.reads) {
            const j = s.pairs[i], c = j < 0 ? 0 : around(s.pairs, i, m);
            if (c < 0.5) continue;
            // Beside an instruction that was put in or taken out the wrong ones are laid together: another number there only leaves the matter open.
            const x = layout[id] ??= { same: 0, moved: 0, open: new Set() };
            if (r.disp[j] === disp) { ++x.same; x.open.delete(disp); (x.seen ??= new Set()).add(disp); } else if (c >= 0.75) ++x.moved;
        }
        for (const id of n.numbers ?? []) {
            const x = layout[id] ??= { same: 0, moved: 0, open: new Set() };
            for (let i = 0; i < n.w.length; ++i) if (n.v[i]) { const j = s.pairs[i]; if (j < 0) continue; if (short(r.value[j]) !== n.v[i]) ++x.moved; else ++x.same; }
        }
        for (const [i, id, plus] of n.fields) {
            const j = s.pairs[i];
            if (j < 0 || r.disp[j] < 0) continue;
            const c = around(s.pairs, i, m);
            if (c < 0.5) continue;
            if (!fields.has(id)) fields.set(id, new Map());
            const v = fields.get(id);
            v.set(r.disp[j] + plus, (v.get(r.disp[j] + plus) ?? 0) + (c > 0.8 && s.shape > 0.92 ? 1 : 0.5));   // one use is enough only in a function that is hardly changed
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
            else if (own && v?.rva === own && (v.clear || v.share === 1 && s.how === 'what calls it')) out[id] = { state: 'found', rva: own, how: s.how === 'its own code' ? 'its own code and what calls it' : s.how, by: v.n, alike: s.shape };
            else if (v || near[k]?.length) out[id] = { state: 'ambiguous', why: v ? 'what calls it does not agree' : 'more than one function looks like it', candidates: (v ? [v.rva, ...v.others] : near[k].slice(0, 4).map(c => start[c.f])).slice(0, 6) };
            else out[id] = { state: 'missing', why: 'nothing looks like it and nothing known calls it' };
        } else if (v?.clear) out[id] = { state: 'found', rva: v.rva, how: 'the code that uses it', by: v.n };
        else if (v) out[id] = { state: 'ambiguous', why: 'the code that uses it does not agree', candidates: [v.rva, ...v.others].slice(0, 6) };
        else out[id] = { state: 'missing', why: 'none of the code that uses it was found' };
    }
    // One place cannot be two things, but for two names of one.
    for (const [id, of] of prints.same ?? []) out[id] = { ...out[of] };
    const taken = new Map(), other = new Set((prints.same ?? []).map(x => x[0]));
    for (const [id, x] of Object.entries(out)) if (x.state === 'found' && !other.has(id)) taken.set(x.rva, [...(taken.get(x.rva) ?? []), id]);
    for (const list of taken.values()) if (list.length > 1) for (const id of list) out[id] = { state: 'ambiguous', why: `found where ${list.filter(x => x !== id).join(', ')} was found too`, candidates: [out[id].rva] };
    // Data has no bytes of its own to compare: the instructions that name it are given with it, those of the functions hardly changed first.
    const naming = new Map();
    settled.forEach((s, k) => {
        if (!s) return;
        const r = read(s.f);
        for (const [i, id] of nodes[k].refs) {
            const j = s.pairs[i], x = kinds.get(id) === 'data' && j >= 0 ? out[id] : null;
            if (x?.state === 'found' && r.target[j] === x.rva) { if (!naming.has(id)) naming.set(id, new Map()); naming.get(id).set(r.at[j], [s.shape, r.len[j]]); }
        }
    });
    for (const [id, at] of naming) out[id].seen = [...at].sort((a, b) => b[1][0] - a[1][0] || a[0] - b[0]).slice(0, 3).map(([rva, [, len]]) => [rva, len]);
    const offsets = {};
    for (const { id, uses } of prints.offsets) {
        const v = [...(fields.get(id) ?? [])].sort((a, b) => b[1] - a[1]), sum = v.reduce((s, x) => s + x[1], 0);
        offsets[id] = !uses ? { state: 'missing', why: 'no code tells it: it is read in the running game' } : !v.length ? { state: 'missing', why: 'no instruction that uses it was found' }
            : v.length === 1 && v[0][1] >= 1 || v[0][1] / sum >= 0.8 && v[0][1] >= 4 ? { state: 'found', value: v[0][0], by: Math.round(v[0][1]) }
                : { state: 'ambiguous', why: 'the instructions that use it do not agree', candidates: v.map(x => x[0]) };
    }
    // An offset that is confirmed nowhere, because its functions are gone or too different there, may be one that moved.
    for (const n of nodes) for (const [, disp, id] of n.reads) { const x = layout[id] ??= { same: 0, moved: 0, open: new Set() }; if (!x.seen?.has(disp)) x.open.add(disp); }
    for (const id in layout) layout[id] = { same: layout[id].same, moved: layout[id].moved, seen: [...layout[id].seen ?? []], open: [...layout[id].open] };
    return { addresses: out, offsets, layout, known: settled.filter(Boolean).length, nodes: nodes.length };
}
