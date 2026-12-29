// The game's exe as a file: its sections, its functions, and each function as a list of comparable words. Reads only.
import fs from 'node:fs';
import { decode, ins, s32, s8 } from './x86.mjs';

const MAX = 9000;  // no function is read further than this many instructions
const mix = (h, x) => { h = Math.imul(h ^ x, 0x9E3779B1); return h ^ (h >>> 15); };

// memory: the file is a copy of the image as it stood in memory, at this address ("0x..."), and not the exe itself.
export function openImage(source, { memory = null } = {}) {
    const b = Buffer.isBuffer(source) ? source : fs.readFileSync(source);
    if (b.length < 0x400 || b.readUInt16LE(0) !== 0x5A4D) throw new Error('not an exe: no MZ header');
    const pe = b.readUInt32LE(0x3C);
    if (pe + 0x108 > b.length || b.readUInt32LE(pe) !== 0x4550) throw new Error('not an exe: no PE header');
    if (b.readUInt16LE(pe + 4) !== 0x8664) throw new Error('not an x86-64 exe');
    const count = b.readUInt16LE(pe + 6), optional = b.readUInt16LE(pe + 20), dirs = pe + 24 + 112;
    const sections = [];
    for (let i = 0, p = pe + 24 + optional; i < count; ++i, p += 40)
        sections.push({ name: b.toString('latin1', p, p + 8).replace(/\0+$/, ''), rva: b.readUInt32LE(p + 12), size: b.readUInt32LE(p + 8), at: b.readUInt32LE(p + 20), raw: b.readUInt32LE(p + 16), flags: b.readUInt32LE(p + 36) });
    if (memory !== null) for (const s of sections) { s.at = s.rva; s.raw = Math.max(0, Math.min(s.size, b.length - s.rva)); }
    const text = sections.find(s => s.name === '.text'), rdata = sections.find(s => s.name === '.rdata');
    if (!text) throw new Error('no .text section');
    const img = { b, stamp: b.readUInt32LE(pe + 8), imageSize: b.readUInt32LE(pe + 24 + 56), base: memory === null ? b.readBigUInt64LE(pe + 24 + 24) : BigInt(memory), memory: memory !== null, sections, text, rdata, pe };
    // The size of the game's own part. A layer that runs the game can have put sections of its own behind it: the linker puts
    // nothing behind the relocations but what is dropped after loading (0x02000000). The addon has to know that they are there.
    const moves = b.readUInt32LE(dirs + 5 * 8), last = sections.findIndex(s => moves && moves >= s.rva && moves < s.rva + s.size), added = last < 0 ? null : sections.slice(last + 1).find(s => !(s.flags & 0x02000000));
    img.ownSize = added ? added.rva : img.imageSize;
    // Where an address of the image stands in the file, or -1 (zeroed memory, or none of it).
    img.off = rva => {
        for (const s of sections) if (rva >= s.rva && rva < s.rva + Math.max(s.size, s.raw)) return rva - s.rva < s.raw ? s.at + rva - s.rva : -1;
        return -1;
    };
    const size = b.readUInt32LE(dirs + 3 * 8 + 4), at = img.off(b.readUInt32LE(dirs + 3 * 8));
    img.functions = readFunctions(img, at, size);
    // An address kept in the data (as the file has it, before it is loaded anywhere): the address of the image, or 0.
    const from = Number(img.base), high = Math.floor(from / 2 ** 32), low = from % 2 ** 32;
    img.pointerAt = rva => {
        const p = img.off(rva);
        if (p < 0 || p + 8 > b.length) return 0;
        const v = (b.readUInt32LE(p + 4) - high) * 2 ** 32 + b.readUInt32LE(p) - low;
        return v > 0 && v < img.imageSize ? v : 0;
    };
    // Where the data keeps the addresses asked for: [where, address].
    img.pointersTo = set => {
        const out = [];
        for (const s of sections) if (s.name === '.rdata' || s.name === '.data')
            for (let p = s.at; p + 8 <= s.at + s.raw; p += 8) { const v = (b.readUInt32LE(p + 4) - high) * 2 ** 32 + b.readUInt32LE(p) - low; if (v > 0 && v < img.imageSize && set.has(v)) out.push([p - s.at + s.rva, v]); }
        return out;
    };
    return img;
}

// Every function with unwind data, and in the gaps between them the small ones without: those begin on 16 bytes, after
// padding, and run up to the next padding.
function readFunctions(img, at, size) {
    const { b, text } = img, start = [], end = [], n = at < 0 ? 0 : Math.floor(size / 12), delta = text.at - text.rva;
    const pairs = new Float64Array(n);
    for (let i = 0; i < n; ++i) pairs[i] = b.readUInt32LE(at + i * 12) * 2 ** 21 + Math.min(b.readUInt32LE(at + i * 12 + 4) - b.readUInt32LE(at + i * 12), 2 ** 21 - 1);
    pairs.sort();
    const gap = (from, to) => {
        let p = from;
        while (p < to) {
            while (p < to && b[p + delta] === 0xCC) ++p;
            if (p >= to) return;
            if (p & 15 && p !== from) { p = (p + 15) & ~15; continue; }
            const s = p;
            let ok = true, last = 0;
            while (p < to && b[p + delta] !== 0xCC) {
                if (!decode(b, p + delta)) { ok = false; break; }
                last = ins.op; p += ins.len;
                if (last === 0xC3 && (p & 15) === 0 && p < to) break;
            }
            if (!ok) { p = (p + 16) & ~15; continue; }
            if (p - s >= 3) { start.push(s); end.push(Math.min(p, to)); }
        }
    };
    let last = text.rva;
    for (let i = 0; i < n; ++i) {
        const s = Math.floor(pairs[i] / 2 ** 21), e = s + pairs[i] % 2 ** 21;
        if (s < text.rva || e > text.rva + text.raw || !e) continue;
        if (s > last) gap(last, s);
        if (start.length && start[start.length - 1] === s) continue;
        start.push(s); end.push(e); last = Math.max(last, e);
    }
    gap(last, text.rva + Math.min(text.size, text.raw));
    return { start: Uint32Array.from(start), end: Uint32Array.from(end), length: start.length };
}

// The function an address stands in: its number, or -1.
export function functionAt(img, rva) {
    const { start, end } = img.functions;
    let lo = 0, hi = start.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (start[m] <= rva) lo = m + 1; else hi = m; }
    return lo && rva < end[lo - 1] ? lo - 1 : -1;
}

// One function's instructions, padding left out. word: what the instruction is, without registers, distances or numbers.
// value: its numbers (an immediate, a field's offset), 0 for none. target: the address it calls, jumps to or names, else 0.
// disp: a field's offset when it reads or writes one through a register that is not the stack's, else -1.
export function makeReader() {
    return { n: 0, word: new Uint32Array(MAX), value: new Uint32Array(MAX), target: new Uint32Array(MAX), disp: new Int32Array(MAX), at: new Uint32Array(MAX), len: new Uint8Array(MAX), constant: new Uint32Array(MAX) };
}
export function readFunction(img, start, end, out) {
    const { b, text } = img, delta = text.at - text.rva, stop = end + delta;
    let p = start + delta, n = 0;
    while (p < stop && n < MAX) {
        if (!decode(b, p)) break;
        const { map, len, modrm } = ins;
        let op = ins.op;
        if (map === 0 && !ins.vex && (op === 0x90 || op === 0xCC) || map === 1 && !ins.vex && op === 0x1F) { p += len; continue; }
        const near = p + len - delta;
        let form = 0, target = 0, value = 0, disp = -1, constant = 0, kind = map;
        if (map === 0) {
            if (op >= 0x70 && op < 0x80) { kind = 1; op += 0x10; }  // a short jump is the same jump
            else if (op === 0xEB) op = 0xE9;
            else if (op === 0x83) op = 0x81;
            else if (op === 0x6B) op = 0x69;
            else if (op === 0x6A) op = 0x68;
            else if (op >= 0x50 && op < 0x60 || op >= 0xB0 && op < 0xC0) op &= 0xF8;
        } else if (map === 1 && !ins.vex && op >= 0xC8 && op < 0xD0) op = 0xC8;
        if (modrm >= 0) {
            const m = b[p + modrm];
            form = (m >> 6) === 3 ? 1 : ins.rip ? 2 : 3;
            if (ins.group) form |= ((m >> 3) & 7) << 2 | 32;
            if (ins.rip) target = (near + s32(b, p + ins.disp)) >>> 0;
            else if (ins.dispLen) {
                const d = ins.dispLen === 1 ? s8(b, p + ins.disp) : s32(b, p + ins.disp);
                const base = ins.sib >= 0 ? b[p + ins.sib] & 7 : m & 7;
                if (!(base === 4 && !(ins.rex & 1))) { disp = d; value = mix(0x51ED, d); }
            }
        }
        if (ins.immLen) {
            const q = p + ins.imm, k = ins.immLen;
            const v = k === 1 ? s8(b, q) : k === 2 ? b[q] | b[q + 1] << 8 : k === 3 ? b[q] : s32(b, q);
            if (ins.rel) target = (near + v) >>> 0;
            else {
                value = mix(value ^ 0x2F1B, v);
                if (k === 8) constant = mix(mix(0x77, v), s32(b, q + 4)) | 1;
                else if (k === 4 && (v >>> 0) >= 0x10000 && (v >>> 0) < 0xFFFF0000) constant = mix(0x33, v) | 1;
            }
        }
        out.word[n] = mix(mix(kind << 9 | op, form), (ins.wide ? 1 : 0) | (ins.small ? 2 : 0) | ins.rep << 2 | (ins.vex ? 1 << 12 : 0));
        out.value[n] = value; out.target[n] = target; out.disp[n] = disp; out.constant[n] = constant; out.at[n] = p - delta; out.len[n] = len;
        ++n; p += len;
    }
    out.n = n;
    return out;
}

// A hash of the text at an address of the read-only data: 0 when what stands there is not text of six letters or more.
export function textHash(img, rva) {
    const s = img.rdata;
    if (!s || rva < s.rva || rva >= s.rva + s.raw) return 0;
    const { b } = img;
    let p = s.at + rva - s.rva, h = 0x5C5C, n = 0;
    if (p > 0 && b[p - 1] !== 0 && b[p - 1] >= 32 && b[p - 1] < 127) return 0;  // the middle of something
    for (; n < 80; ++n, ++p) {
        const c = b[p];
        if (c === 0) break;
        if (c < 32 || c > 126) return 0;
        h = mix(h, c);
    }
    return n < 6 ? 0 : h | 1;
}
export { mix };
