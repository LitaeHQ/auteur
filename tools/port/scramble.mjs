// Makes an exe that is like the game's but has everything somewhere else, to try the porting tool on. It is a file to be
// read, not a game to be started, and NOT another build of the game: how a real update changes the code is a guess here.
// Every function gets another place, order and padding, every global another address, and all that points at them is
// written again. On top of that some functions are changed: other numbers, other registers, other field offsets,
// instructions put in or taken out, whole functions gone. truth() says where a thing of the old exe stands now,
// swapped() whether the registers rsi and rdi were exchanged in the function it is in.
import { decode, ins, s32, s8 } from './x86.mjs';

export function random(seed) { let s = seed >>> 0 || 1; const next = () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 2 ** 32; }; next(); next(); return next; }
const bound = (a, x) => { let lo = 0, hi = a.length; while (lo < hi) { const m = (lo + hi) >> 1; if (a[m] <= x) lo = m + 1; else hi = m; } return lo - 1; };
const align = (x, n) => Math.ceil(x / n) * n;

// how: { seed, edited: share of the functions that are changed, depth: share of their instructions, inserted: share of the
// changed ones that also gain or lose instructions, fields: true to move fields, gone: addresses of functions to take out }
export function scramble(img, how) {
    const { b, text, functions: { start, end, length } } = img, rnd = random(how.seed), delta = text.at - text.rva;
    const { edited = 0, depth = 0.05, inserted = 0.5, fields = false, gone = [], shuffle = true } = how, removed = new Set(gone);
    // Blocks: from one function to the next. Pieces that do not begin on 16 bytes belong to the one before.
    // So do two that a short jump goes between.
    const textEnd = text.rva + Math.min(text.size, text.raw), all = [];
    for (let f = 0; f < length; ++f) if (!(start[f] & 15) || !all.length) all.push(start[f]);
    all[0] = text.rva;
    const glued = new Uint8Array(all.length);
    for (let k = 0; k < all.length; ++k) {
        const s = all[k], e = all[k + 1] ?? textEnd;
        for (let p = s; p < e && decode(b, p + delta); p += ins.len) if (ins.rel && ins.immLen === 1) {
            const to = p + ins.len + s8(b, p + delta + ins.imm);
            if (to >= s && to < e) continue;
            const i = bound(all, to);
            for (let j = Math.min(i, k) + 1; j <= Math.max(i, k); ++j) glued[j] = 1;
        }
    }
    const from = all.filter((_, k) => !glued[k]), n = from.length, order = new Uint32Array(n);
    for (let i = 0; i < n; ++i) order[i] = i;
    if (shuffle) for (let i = n - 1; i > 0; --i) { const j = Math.floor(rnd() * (i + 1)), x = order[i]; order[i] = order[j]; order[j] = x; }
    // A field's new offset: the same for the same offset everywhere, as if structures had grown.
    const grown = new Map();
    const field = d => {
        if (!fields || d < 0x18 || d > 0x4000 || d >= 0x70 && d < 0x80) return d;
        if (d < 0x70) { if (!grown.has(-(d >> 4))) grown.set(-(d >> 4), rnd() < 0.5 ? 0 : 8); return d + grown.get(-(d >> 4)); }
        const part = d >> 6;
        if (!grown.has(part)) grown.set(part, rnd() < 0.5 ? 0 : 8 * (1 + Math.floor(rnd() * 4)));
        return d + grown.get(part);
    };

    const out = Buffer.alloc(Math.floor(text.raw * 1.35) + 0x200000, 0xCC), newStart = new Uint32Array(n), moved = new Map(), swapped = new Set();
    let cursor = 0, fixes = 0;
    let fixAt = new Uint32Array(1 << 23), fixEnd = new Uint32Array(1 << 23), fixTo = new Uint32Array(1 << 23);
    const fix = (at, next, to) => {
        if (fixes === fixAt.length) { const g = a => { const c = new Uint32Array(a.length * 2); c.set(a); return c; }; fixAt = g(fixAt); fixEnd = g(fixEnd); fixTo = g(fixTo); }
        fixAt[fixes] = at; fixEnd[fixes] = next; fixTo[fixes++] = to;
    };
    const spare = [];
    let changed = 0;
    for (const k of order) {
        const s = from[k], e = k + 1 < n ? from[k + 1] : textEnd;
        const first = fixes, cut = cursor + (16 * Math.floor(rnd() * 4));
        const edit = rnd() < edited && e - s > 24, grow = edit && rnd() < inserted;
        if (removed.has(s)) {  // gone: another function's likeness is not left behind either
            newStart[k] = cut; cursor = cut + 16; out[cut] = 0xC3;
            continue;
        }
        const tryBlock = (edit, grow) => {
            fixes = first;
            let p = s, w = cut, swap = edit && rnd() < 0.5;
            const olds = [], news = [], shorts = [];
            if (swap) for (let q = s; q < e && decode(b, q + delta); q += ins.len) if (ins.map === 0 && ins.op >= 0xA4 && ins.op < 0xB0 && ins.op !== 0xA8 && ins.op !== 0xA9) { swap = false; break; }
            while (p < e) {
                const at = p + delta;
                if (!decode(b, at) || p + ins.len > e) { b.copy(out, w, at, e + delta); w += e - p; p = e; break; }  // a table between the code
                const L = ins.len, plain = !(ins.map === 0 && (ins.op === 0xCC || ins.op === 0x90));
                olds.push(p); news.push(w);
                if (grow && plain && rnd() < depth) {
                    if (rnd() < 0.5 && spare.length) { const x = spare[Math.floor(rnd() * spare.length)]; x.copy(out, w); w += x.length; }
                    else if (!ins.rel && !ins.rip && ins.immLen < 8 && !(ins.map === 0 && (ins.op & 0xF0) === 0x50) && ins.op !== 0xC3 && ins.op !== 0xFF) { p += L; continue; }  // left out
                }
                const o = w;
                b.copy(out, o, at, at + L);
                const dispAt = ins.disp, dispLen = ins.dispLen, immAt = ins.imm, immLen = ins.immLen, rip = ins.rip, rel = ins.rel, modrm = ins.modrm, sib = ins.sib, group = ins.group, map = ins.map, op = ins.op, vex = ins.vex;
                const mod = modrm >= 0 ? b[at + modrm] >> 6 : 3, base = sib >= 0 ? b[at + sib] & 7 : modrm >= 0 ? b[at + modrm] & 7 : 0, stack = base === 4 && !(ins.rex & 1);
                if (rip) fix(o + dispAt, o + L, (p + L + s32(b, at + dispAt)) >>> 0);
                else if (dispLen === 4 && !stack && mod !== 3) out.writeInt32LE(field(out.readInt32LE(o + dispAt)), o + dispAt);
                else if (dispLen === 1 && !stack && mod !== 3) out[o + dispAt] = b[at + dispAt] < 0x80 ? field(b[at + dispAt]) : b[at + dispAt];
                if (rel && immLen === 4) fix(o + immAt, o + L, (p + L + s32(b, at + immAt)) >>> 0);
                else if (rel) shorts.push([o + immAt, o + L, p + L + s8(b, at + immAt)]);
                else if (edit && immLen && immLen < 8 && plain && op !== 0xC2 && rnd() < depth) out[o + immAt] ^= 1 + Math.floor(rnd() * 14);
                if (swap && plain) {
                    const six = x => x === 6 ? 7 : x === 7 ? 6 : x;
                    if (modrm >= 0) {
                        let m = out[o + modrm];
                        if (!group) m = (m & 0xC7) | six((m >> 3) & 7) << 3;
                        if (mod === 3 || sib < 0 && (m & 7) !== 4) m = (m & 0xF8) | six(m & 7);
                        out[o + modrm] = m;
                        if (sib >= 0) { const x = out[o + sib]; out[o + sib] = (x & 0xC0) | six((x >> 3) & 7) << 3 | six(x & 7); }
                    } else if (!vex && map === 0 && (op >= 0x50 && op < 0x60 || op >= 0xB0 && op < 0xC0)) out[o + ins.len - immLen - 1] = (op & 0xF8) | six(op & 7);
                }
                if (spare.length < 400 && L > 2 && L < 9 && !rip && !rel && !immLen && plain && op !== 0xFF && map < 2) spare.push(Buffer.from(b.subarray(at, at + L)));
                w += L; p += L;
            }
            for (const [q, next, to] of shorts) {  // short jumps stay short, or this block is left as it was
                const i = to >= s && to < e ? bound(olds, to) : -1;
                if (i < 0) continue;
                const d = news[i] + (to - olds[i]) - next;
                if (d < -128 || d > 127) return 0;
                out[q] = d;
            }
            if (grow) moved.set(k, [olds, news.map(x => x - cut)]);
            if (edit) ++changed;
            if (swap) swapped.add(k); else swapped.delete(k);
            return w;
        };
        let w = tryBlock(edit, grow);
        if (!w) { moved.delete(k); w = tryBlock(edit, false) || tryBlock(false, false); }
        newStart[k] = cut;
        out.fill(0xCC, w, align(w, 16));
        cursor = align(w, 16);
    }

    // The data: cut at addresses the code names, and moved apart there.
    const named = new Set();
    for (let i = 0; i < fixes; ++i) if (fixTo[i] >= text.rva + text.size && !(fixTo[i] & 15)) named.add(fixTo[i]);
    const cuts = Uint32Array.from([...named].filter(() => rnd() < 0.05)).sort(), textRaw = align(cursor, 0x200);
    let next = align(text.rva + cursor, 0x1000);
    const placed = [];   // [section, new address, [old, new] cut points]
    for (const s of img.sections) {
        if (s === text) { placed.push({ s, rva: s.rva, size: cursor }); continue; }
        const rva = next, points = [[s.rva, rva]];
        if (s.name === '.rdata' || s.name === '.data') {
            let add = 0;
            for (const c of cuts) if (c > s.rva && c < s.rva + s.size) { add += 16 * (1 + Math.floor(rnd() * 8)); points.push([c, rva + c - s.rva + add]); }
        }
        const last = points[points.length - 1], size = last[1] + s.rva + s.size - last[0] - rva;
        placed.push({ s, rva, size, points });
        next = align(rva + size, 0x1000);
    }
    const olds = placed.flatMap(p => p.points ?? []).sort((a, b) => a[0] - b[0]), keys = olds.map(x => x[0]);
    const where = a => {
        if (a >= text.rva && a < text.rva + text.size) {
            const k = bound(from, a), m = moved.get(k);
            if (!m) return text.rva + newStart[k] + a - from[k];
            const i = bound(m[0], a);
            return text.rva + newStart[k] + m[1][i] + a - m[0][i];
        }
        const i = bound(keys, a);
        return i < 0 ? a : olds[i][1] + a - olds[i][0];
    };
    for (let i = 0; i < fixes; ++i) out.writeInt32LE((where(fixTo[i]) - text.rva - fixEnd[i]) | 0, fixAt[i]);

    // The file: headers, the code, every other section with its pieces apart, and the pointers in it (.reloc names them).
    const head = Buffer.from(b.subarray(0, Math.min(...img.sections.filter(s => s.raw).map(s => s.at)))), bodies = [head];
    let at = head.length;
    const optional = head.readUInt16LE(img.pe + 20), table = img.pe + 24 + optional;
    const files = placed.map((p, i) => {
        let body;
        if (p.s === text) body = out.subarray(0, textRaw);
        else {
            const last = p.points[p.points.length - 1], raw = p.s.raw ? align(Math.max(0, last[1] - p.rva + p.s.raw - (last[0] - p.s.rva)), 0x200) : 0;
            body = Buffer.alloc(raw);
            p.points.forEach(([old, now], q) => {
                const stop = q + 1 < p.points.length ? p.points[q + 1][0] : p.s.rva + Math.max(p.s.raw, 0), a = old - p.s.rva, z = Math.min(stop - p.s.rva, p.s.raw);
                if (z > a) b.copy(body, now - p.rva, p.s.at + a, p.s.at + z);
            });
        }
        const h = table + i * 40;
        head.writeUInt32LE(p.size, h + 8); head.writeUInt32LE(p.rva, h + 12); head.writeUInt32LE(body.length, h + 16); head.writeUInt32LE(body.length ? at : 0, h + 20);
        bodies.push(body); at += body.length;
        return { ...p, body };
    });
    const put = a => { const p = files.find(p => a >= p.rva && a < p.rva + p.body.length); return p ? [p.body, a - p.rva] : null; };
    const dir = i => img.pe + 24 + 112 + i * 8, relocAt = img.off(b.readUInt32LE(dir(5))), relocSize = b.readUInt32LE(dir(5) + 4);
    for (let p = relocAt; p < relocAt + relocSize;) {
        const page = b.readUInt32LE(p), size = b.readUInt32LE(p + 4);
        if (size < 8) break;
        for (let q = p + 8; q < p + size; q += 2) {
            const x = b.readUInt16LE(q), a = page + (x & 0xFFF), old = img.pointerAt(a);
            if (x >> 12 !== 10 || !old) continue;
            const to = put(where(a));
            if (to) to[0].writeBigUInt64LE(img.base + BigInt(where(old)), to[1]);
        }
        p += size;
    }
    const pdata = files.find(p => p.s.name === '.pdata');
    if (pdata) {
        const rows = [];
        for (let p = pdata.s.at, q = 0, m = Math.floor(b.readUInt32LE(dir(3) + 4) / 12); q < m; ++q, p += 12) {
            const s = b.readUInt32LE(p), e = b.readUInt32LE(p + 4), u = b.readUInt32LE(p + 8);
            if (s < text.rva || e > textEnd) continue;
            const k = bound(from, s);
            if (removed.has(from[k])) { if (from[k] === s) rows.push([where(s), where(s) + 1, where(u)]); continue; }
            // The last byte's new place, then one on: what follows the function may be somewhere else.
            const z = where(s), m2 = moved.get(k), last = m2 ? bound(m2[0], e - 1) : 0;
            rows.push([z, m2 ? text.rva + newStart[k] + m2[1][last] + e - m2[0][last] : z + e - s, where(u)]);
        }
        rows.sort((a, b) => a[0] - b[0]);
        pdata.body.fill(0);
        rows.forEach((r, i) => r.forEach((x, j) => pdata.body.writeUInt32LE(x >>> 0, i * 12 + j * 4)));
        head.writeUInt32LE(rows.length * 12, dir(3) + 4);
    }
    for (let i = 0; i < 16; ++i) { const a = b.readUInt32LE(dir(i)); if (a && i !== 4) head.writeUInt32LE(where(a), dir(i)); }
    head.writeUInt32LE(0, dir(5)); head.writeUInt32LE(0, dir(5) + 4);
    head.writeUInt32LE(how.stamp ?? 1, img.pe + 8);
    head.writeUInt32LE(next, img.pe + 24 + 56);
    return { exe: Buffer.concat(bodies), truth: a => removed.has(from[bound(from, a)]) && a < textEnd ? null : where(a), swapped: a => swapped.has(bound(from, a)), field, changed, blocks: n };
}
