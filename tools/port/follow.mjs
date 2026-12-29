// Follows pointers through a function, straight down its instructions: which register holds what a call gave back, or what
// the function itself was given, and at which offsets it is read or written. Only what is certain is followed: a register
// that something else is written to is let go, and so are the ones a call may change.
import { decode, ins, s32, s8 } from './x86.mjs';

const VOLATILE = [0, 1, 2, 8, 9, 10, 11];
// Instructions that write no general register of theirs: test, cmp, stores, floating point, branches.
const quiet = (map, op, vex, group, reg) => map === 0 && (op === 0x84 || op === 0x85 || op === 0x38 || op === 0x39 || op === 0x3A || op === 0x3B || op === 0x3C || op === 0x3D || op === 0xA8 || op === 0xA9 || (op === 0x80 || op === 0x81 || op === 0x83) && reg === 7 || op === 0xF6 && reg < 2 || op === 0xF7 && reg < 2)
    || map === 1 && (op === 0xA3 || op === 0xBA && reg === 4 || op === 0x18 || op === 0x0D || op === 0x1F || op === 0xAE);

// How many bytes the instruction read last moves, where that is plain to see: whole registers. Else 1.
function sizeOf() {
    const { map, op, wide, rep, small } = ins;
    if (map === 0) return (op & 1 || op === 0x63) && !(op >= 0x70 && op < 0x80) && op !== 0x83 && op !== 0x6B ? wide ? 8 : small ? 2 : 4 : 1;
    if (map !== 1 || ![0x10, 0x11, 0x28, 0x29, 0x6F, 0x7F, 0x58, 0x59, 0x5C, 0x54, 0x57].includes(op)) return 1;
    if (rep && op !== 0x6F && op !== 0x7F) return rep === 0xF3 ? 4 : 8;
    return 16;  // of one of 32, the first half: the other may be another field
}

// given(target): what a call to that address gives back (a name), or nothing. visit(address, name, offset, size, plus): an access through a
// pointer known by that name, of so many bytes. plus: how much of the offset was in the pointer already. args: the function's own four arguments are followed as 'arg1' to 'arg4'.
export function follow(img, start, end, given, visit, { args = false } = {}) {
    const { b, text } = img, delta = text.at - text.rva;
    const reg = new Array(16).fill(null);     // { name, plus }
    const stack = new Map();                // offset from rsp -> the same
    if (args) [1, 2, 8, 9].forEach((r, i) => { reg[r] = { name: 'arg' + (i + 1), plus: 0 }; });
    for (let p = start; p < end; p += ins.len) {
        const at = p + delta;
        if (!decode(b, at)) return;
        const { map, op, vex, rex, modrm, sib, disp, dispLen, rip, imm } = ins;
        if (map === 0 && !vex && (op === 0xCC || op === 0x90)) continue;
        if (map === 0 && !vex && op === 0xE8) {
            const name = given((p + ins.len + s32(b, at + imm)) >>> 0);
            for (const r of VOLATILE) reg[r] = null;
            if (name) reg[0] = { name, plus: 0 };
            continue;
        }
        if (modrm < 0) {
            if (map === 0 && !vex && (op & 0xF8) === 0xB8) reg[(op & 7) | (rex & 1) << 3] = null;        // mov r, number
            else if (map === 0 && !vex && (op & 0xF8) === 0x58) reg[(op & 7) | (rex & 1) << 3] = null;   // pop
            else if (map === 0 && !vex && op < 0x40 && (op & 7) === 5 && op !== 0x3D) reg[0] = null;     // rax and a number
            else if (map === 0 && !vex && (op === 0x98 || op >= 0xA0 && op < 0xB0 && op !== 0xA8 && op !== 0xA9)) reg[0] = null;
            continue;
        }
        const m = b[at + modrm], mod = m >> 6, r = (m >> 3 & 7) | (rex & 4) << 1, rm = (m & 7) | (rex & 1) << 3;
        const d = !dispLen || rip ? 0 : dispLen === 1 ? s8(b, at + disp) : s32(b, at + disp);
        const base = mod === 3 || rip ? -1 : sib >= 0 ? ((b[at + sib] & 7) === 5 && mod === 0 ? -1 : (b[at + sib] & 7) | (rex & 1) << 3) : rm;
        const indexed = sib >= 0 && ((b[at + sib] >> 3 & 7) | (rex & 2) << 2) !== 4, onStack = base === 4 && !indexed;
        const plain = map === 0 && !vex;
        if (plain && op === 0x8D) {   // lea
            const from = base >= 0 && !indexed ? reg[base] : null;
            if (from) visit(p, from.name, from.plus + d, 1, from.plus);
            reg[r] = from ? { name: from.name, plus: from.plus + d } : null;
            continue;
        }
        if (base >= 0 && reg[base]) visit(p, reg[base].name, reg[base].plus + d, sizeOf(), reg[base].plus);
        if (plain && op === 0xFF && (m >> 3 & 7) === 2) { for (const x of VOLATILE) reg[x] = null; continue; }
        if (plain && ins.wide && op === 0x89) { if (mod === 3) reg[rm] = reg[r]; else if (onStack) stack.set(d, reg[r]); continue; }
        if (plain && ins.wide && op === 0x8B) { 
            const from = base >= 0 ? reg[base] : null;   // a pointer that stands in it: its name with a > behind it
            reg[r] = mod === 3 ? reg[rm] : onStack ? stack.get(d) ?? null : from && !from.name.endsWith('>>') ? { name: from.name + '>', plus: 0 } : null;
            continue;
        }
        if (plain && (op === 0x88 || op === 0x89 || op === 0xC6 || op === 0xC7)) { if (mod === 3) reg[rm] = null; else if (onStack) stack.delete(d); continue; }
        if (quiet(map, op, vex, ins.group, m >> 3 & 7)) continue;
        if (vex || map === 1 && (op >= 0x10 && op < 0x18 || op >= 0x28 && op < 0x30 && op !== 0x2C && op !== 0x2D || op >= 0x51 && op < 0x7E)) continue;  // floating point registers
        if (map === 1 && op >= 0x80 && op < 0x90) continue;
        // Everything else may write either register it names.
        if (!ins.group) reg[r] = null;
        if (mod === 3) reg[rm] = null;
    }
}

// May the instruction at rva write this register? Yes when in doubt.
export function writes(img, rva, r) {
    const { b } = img, at = img.off(rva);
    if (at < 0 || !decode(b, at)) return true;
    const { map, op, vex, rex, modrm } = ins, plain = map === 0 && !vex;
    if (plain && (op === 0xE8 || op === 0xFF && modrm >= 0 && (b[at + modrm] >> 3 & 7) === 2)) return VOLATILE.includes(r);
    if (modrm < 0) return plain && ((op & 0xF0) === 0xB0 || (op & 0xF8) === 0x58) ? ((op & 7) | (rex & 1) << 3) === r : plain && (op < 0x40 || op >= 0x98 && op < 0xB0) ? r === 0 || op >= 0xA4 && (r === 6 || r === 7 || r === 1) : false;
    const m = b[at + modrm], reg = (m >> 3 & 7) | (rex & 4) << 1, rm = m >> 6 === 3 ? (m & 7) | (rex & 1) << 3 : -1;
    if (quiet(map, op, vex, ins.group, m >> 3 & 7)) return false;
    if (plain && (op === 0x88 || op === 0x89 || op < 0x40 && (op & 7) < 2)) return rm === r;
    if (plain && (op === 0x8B || op === 0x8A || op === 0x8D || op === 0x63)) return reg === r;
    if (vex && map === 1 && op !== 0x50 && op !== 0x7E && op !== 0xD7 && op !== 0xC5 && op !== 0x2C && op !== 0x2D) return false;
    return !ins.group && reg === r || rm === r;
}
// What an instruction does with the stack through rsp: { from, word, sets }. from: the offset it uses, -1 for none. word: which
// instruction, offset and size, without its other registers. sets: it moves rsp by a number.
export function stackUse(img, rva) {
    const { b } = img, at = img.off(rva), none = { from: -1, word: 0, sets: false };
    if (at < 0 || !decode(b, at) || ins.modrm < 0) return none;
    const { map, op, rex, modrm, sib, disp, dispLen, imm, immLen } = ins, m = b[at + modrm], mod = m >> 6;
    if (map === 0 && (op === 0x81 || op === 0x83) && mod === 3 && (m & 7) === 4 && !(rex & 1)) {
        const v = immLen === 1 ? s8(b, at + imm) : s32(b, at + imm);
        return { from: -1, word: (0x5B00000 ^ (m >> 3 & 7) << 16 ^ v) >>> 0, sets: true };
    }
    if (mod === 3 || sib < 0 || (b[at + sib] & 7) !== 4 || rex & 1 || (b[at + sib] >> 3 & 7) !== 4 || rex & 2) return none;
    const from = !dispLen ? 0 : dispLen === 1 ? s8(b, at + disp) : s32(b, at + disp);
    return { from, word: (from << 12 ^ map << 9 ^ op ^ (ins.wide ? 0x800 : 0)) >>> 0, sets: false };
}
