// Reads x86-64 instructions just far enough for porting: how long each one is, and where its displacement, its immediate
// and its register fields stand. No names and no text; tools/tests/port-build.test.mjs holds it against known code.

// What an opcode brings along. M: a ModRM byte. The rest is the immediate: B one byte, Z two or four, V up to eight,
// W two, E three (enter), J a jump of one byte, L a jump of four, A an absolute address, G an immediate only for /0 and /1.
const NONE = 0, M = 1, B = 2, Z = 4, V = 8, W = 16, E = 32, J = 64, L = 128, A = 256, G = 512, BAD = 1024;
const one = new Uint16Array(256), two = new Uint16Array(256);
for (let i = 0; i < 0x40; ++i) one[i] = (i & 7) < 4 ? M : (i & 7) === 4 ? B : (i & 7) === 5 ? Z : BAD;
for (let i = 0x60; i < 0x63; ++i) one[i] = BAD;
one[0x63] = M; one[0x68] = Z; one[0x69] = M | Z; one[0x6A] = B; one[0x6B] = M | B;
for (let i = 0x70; i < 0x80; ++i) one[i] = J;
one[0x80] = M | B; one[0x81] = M | Z; one[0x82] = BAD; one[0x83] = M | B;
for (let i = 0x84; i < 0x90; ++i) one[i] = M;
one[0x9A] = BAD;
for (let i = 0xA0; i < 0xA4; ++i) one[i] = A;
one[0xA8] = B; one[0xA9] = Z;
for (let i = 0xB0; i < 0xB8; ++i) one[i] = B;
for (let i = 0xB8; i < 0xC0; ++i) one[i] = V;
one[0xC0] = one[0xC1] = one[0xC6] = M | B; one[0xC2] = one[0xCA] = W; one[0xC7] = M | Z; one[0xC8] = E; one[0xCD] = B; one[0xCE] = BAD;
for (let i = 0xD0; i < 0xD4; ++i) one[i] = M;
for (let i = 0xD4; i < 0xD7; ++i) one[i] = BAD;
for (let i = 0xD8; i < 0xE0; ++i) one[i] = M;
for (let i = 0xE0; i < 0xE4; ++i) one[i] = J;
for (let i = 0xE4; i < 0xE8; ++i) one[i] = B;
one[0xE8] = one[0xE9] = L; one[0xEA] = BAD; one[0xEB] = J; one[0xF6] = M | B | G; one[0xF7] = M | Z | G; one[0xFE] = one[0xFF] = M;
two.fill(M);
for (const i of [0x05, 0x06, 0x07, 0x08, 0x09, 0x0B, 0x30, 0x31, 0x32, 0x33, 0x34, 0x35, 0x37, 0x77, 0xA0, 0xA1, 0xA2, 0xA8, 0xA9, 0xAA]) two[i] = NONE;
for (let i = 0xC8; i < 0xD0; ++i) two[i] = NONE;
for (let i = 0x80; i < 0x90; ++i) two[i] = L;
for (const i of [0x0F, 0x70, 0x71, 0x72, 0x73, 0xA4, 0xAC, 0xBA, 0xC2, 0xC4, 0xC5, 0xC6]) two[i] = M | B;
for (const i of [0x04, 0x0A, 0x0C]) two[i] = BAD;
// Opcodes whose ModRM.reg picks the operation and names no register.
const group = new Uint8Array(512);
for (const i of [0x80, 0x81, 0x83, 0x8F, 0xC0, 0xC1, 0xC6, 0xC7, 0xD0, 0xD1, 0xD2, 0xD3, 0xF6, 0xF7, 0xFE, 0xFF]) group[i] = 1;
for (let i = 0xD8; i < 0xE0; ++i) group[i] = 1;
for (const i of [0x00, 0x01, 0x0D, 0x18, 0x1F, 0x71, 0x72, 0x73, 0xAE, 0xBA, 0xC7]) group[256 + i] = 1;

// The instruction read last. One object, written again by every call: a whole exe is thirty million of them.
export const ins = {
    len: 0, map: 0, op: 0, vex: false, wide: false, small: false, rep: 0, rex: 0, rexAt: -1,
    modrm: -1, sib: -1, group: false,
    disp: -1, dispLen: 0, rip: false,  // where the displacement stands, from the instruction's first byte
    imm: -1, immLen: 0, rel: false,    // rel: the immediate is a distance to jump or call
};

// Reads the instruction at b[p]. False when there is none.
export function decode(b, p) {
    const start = p;
    let small = false, addr32 = false, rep = 0, rex = 0, rexAt = -1, c = b[p];
    for (let i = 0; ; ++i) {
        if (i > 14) return false;
        if (c === 0x66) small = true;
        else if (c === 0x67) addr32 = true;
        else if (c === 0xF2 || c === 0xF3) rep = c;
        else if (c !== 0x2E && c !== 0x36 && c !== 0x3E && c !== 0x26 && c !== 0x64 && c !== 0x65 && c !== 0xF0) break;
        c = b[++p];
    }
    let map = 0, vex = false, what, op;
    if ((c & 0xF0) === 0x40) { rex = c; rexAt = p - start; c = b[++p]; }
    if (c === 0xC5) { vex = true; map = 1; rex = (~b[p + 1] >> 5) & 4; op = b[p + 2]; p += 3; }
    else if (c === 0xC4) { vex = true; map = b[p + 1] & 31; rex = ((~b[p + 1] >> 5) & 7) | ((b[p + 2] >> 4) & 8); op = b[p + 3]; p += 4; }
    else if (c === 0x62) { vex = true; map = b[p + 1] & 7; rex = ((~b[p + 1] >> 5) & 7) | ((b[p + 2] >> 4) & 8); op = b[p + 4]; p += 5; }
    else if (c === 0x0F) {
        c = b[++p];
        if (c === 0x38) { map = 2; op = b[++p]; } else if (c === 0x3A) { map = 3; op = b[++p]; } else { map = 1; op = c; }
        ++p;
    } else { op = c; ++p; }
    if (vex && (map < 1 || map > 3)) return false;
    what = map === 0 ? one[op] : map === 1 ? two[op] : map === 2 ? M : M | B;
    if (what & BAD) return false;
    ins.map = map; ins.op = op; ins.vex = vex; ins.wide = (rex & 8) !== 0; ins.small = small; ins.rep = rep; ins.rex = rex; ins.rexAt = rexAt;
    ins.modrm = ins.sib = ins.disp = ins.imm = -1; ins.dispLen = ins.immLen = 0; ins.rip = ins.rel = false;
    ins.group = map < 2 && !(vex && map === 1 && op < 0x70) && group[(map << 8) + op] === 1;
    if (what & M) {
        const m = b[p], mod = m >> 6, rm = m & 7;
        ins.modrm = p++ - start;
        if (mod !== 3) {
            let base = rm;
            if (rm === 4) { base = b[p] & 7; ins.sib = p++ - start; }
            const n = mod === 1 ? 1 : mod === 2 || (mod === 0 && base === 5) ? 4 : 0;
            if (n) { ins.disp = p - start; ins.dispLen = n; ins.rip = mod === 0 && rm === 5; p += n; }
        }
        if ((what & G) && ((m >> 3) & 7) > 1) what = M;
    }
    let n = 0;
    if (what & B) n = 1;
    else if (what & J) { n = 1; ins.rel = true; }
    else if (what & L) { n = 4; ins.rel = true; }
    else if (what & Z) n = small && !(rex & 8) ? 2 : 4;
    else if (what & V) n = rex & 8 ? 8 : small ? 2 : 4;
    else if (what & W) n = 2;
    else if (what & E) n = 3;
    else if (what & A) n = addr32 ? 4 : 8;
    if (n) { ins.imm = p - start; ins.immLen = n; p += n; }
    ins.len = p - start;
    return ins.len < 16;
}

export const s32 = (b, p) => b[p] | (b[p + 1] << 8) | (b[p + 2] << 16) | (b[p + 3] << 24);
export const s8 = (b, p) => (b[p] << 24) >> 24;
