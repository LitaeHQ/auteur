// The files that say what Auteur needs (needs.h) and where it stands in a build (where_<timestamp>.h): read and written.
import fs from 'node:fs';
import path from 'node:path';
import { decode, ins } from './x86.mjs';
import { functionAt } from './image.mjs';

export const FOLDER = path.join(import.meta.dirname, '../../addon/src/engine/builds');
export const PRINTS = path.join(import.meta.dirname, 'fingerprints.json.gz');

export function readNeeds(file = path.join(FOLDER, 'needs.h')) {
    const text = fs.readFileSync(file, 'utf8'), addresses = [], fields = [], features = new Map(), hooks = [];
    for (const line of text.split('\n')) {
        let m;
        if ((m = /^ADDRESS\((\w+), (fn|code|data), (\d+), "(.*)"\)/.exec(line))) addresses.push({ id: m[1], kind: m[2], skip: Number(m[3]), what: m[4] });
        else if ((m = /^FIELD\((\w+), "(.*?)", "(.*)"\)/.exec(line))) fields.push({ id: m[1], from: m[2].split(' ').filter(Boolean), what: m[3] });
        else if ((m = /^HOOK\((\w+), (\d+), "(.*?)", (\w+), (\w+)\)/.exec(line))) hooks.push({ id: m[1], count: Number(m[2]), registers: m[3].split(' ').filter(Boolean), from: Number(m[4]), to: Number(m[5]) });
        else if ((m = /^FEATURE\((\w+), (whole|part|byhand), "(.*)"\)/.exec(line))) features.set(m[1], { id: m[1], whole: m[2] === 'whole', byHand: m[2] === 'byhand', what: m[3], needs: [], reads: [] });
        else if ((m = /^NEED\((\w+), (\w+)\)/.exec(line))) features.get(m[1]).needs.push(m[2]);
        else if ((m = /^READS\((\w+), (\w+)\)/.exec(line))) features.get(m[1]).reads.push(m[2]);
    }
    return { addresses, fields, hooks, features: [...features.values()], sum: sumOf(needsText(text)) };
}

// FNV-1a over the text's bytes, as addon/src/engine/builds/from_file.h has it: "0x...".
export function sumOf(text) {
    let hi = 0xCBF29CE4, lo = 0x84222325;
    for (const c of Buffer.from(text, 'utf8')) {  // times 0x100000001B3, in halves of 32 bits
        lo = (lo ^ c) >>> 0;
        const low = lo * 0x1B3, high = hi * 0x1B3 + lo * 0x100 + Math.floor(low / 2 ** 32);
        lo = low >>> 0; hi = high >>> 0;
    }
    return '0x' + ((BigInt(hi) << 32n) | BigInt(lo)).toString(16).toUpperCase().padStart(16, '0');
}
// What each address and field means, by name: fingerprints that were taken for another meaning are not used for it.
export const meanings = needs => Object.fromEntries([...needs.addresses.map(a => [a.id, `${a.kind} ${a.what}`]), ...needs.fields.map(f => [f.id, `${f.from.join(' ')} ${f.what}`])]);
// needs.h without its remarks and spaces, a line for each entry: what a description means. The addon makes the same from its macros.
export function needsText(text) {
    let out = '';
    for (const line of text.split('\n')) {
        const m = /^(ADDRESS|FIELD|FEATURE|NEED|READS|MAY|HOOK)\((.*)\)\s*(?:\/\/.*)?$/.exec(line.trimEnd());
        if (m) out += [m[1], ...m[2].match(/"(?:[^"\\]|\\.)*"|[^,\s][^,]*/g).map(x => x.trim().replace(/^"|"$/g, ''))].join(' ') + '\n';
    }
    return out;
}

export function readBuild(file) {
    const out = { stamp: 0, imageSize: 0, textEnd: 0, at: new Map(), fields: new Map(), layout: new Map() };
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
        let m;
        if ((m = /^BUILD\((\d+)u, (0x\w+), (0x\w+)\)/.exec(line))) [out.stamp, out.imageSize, out.textEnd] = m.slice(1).map(Number);
        else if ((m = /^AT\((\w+), (0x\w+), "(.*?)"\)/.exec(line))) out.at.set(m[1], { rva: Number(m[2]), bytes: m[3] });
        else if ((m = /^SEEN\((\w+), (0x\w+), "(.*?)"\)/.exec(line))) (out.at.get(m[1]).seen ??= []).push({ rva: Number(m[2]), bytes: m[3] });
        else if ((m = /^OFFSET\((\w+), (0x\w+), (\w+)\)/.exec(line))) out.fields.set(m[1], { value: Number(m[2]), state: m[3] });
        else if ((m = /^LAYOUT\((\w+), (\w+)\)/.exec(line))) out.layout.set(m[1], m[2]);
    }
    return out;
}

// What stands at an address, to be compared before it is used: whole instructions of 16 bytes or a little more, no further
// than the function goes. Loads from gs: are left open: a layer that runs the game writes calls of its own over them.
export function bytesAt(img, rva, kind, skip = 0) {
    if (kind === 'data') return '';
    const f = functionAt(img, rva), stop = f < 0 ? rva + 16 : img.functions.end[f], out = [];
    let p = rva, at = img.off(rva);
    while (p < stop && out.length < (kind === 'code' ? 5 : skip + 16)) {
        if (!decode(img.b, at)) break;
        let gs = false;
        for (let i = 0; i < 4 && i < ins.len; ++i) if (img.b[at + i] === 0x65) gs = true; else if (img.b[at + i] !== 0x66) break;
        // In a copy of the memory a jump or call out of the image is a hook somebody put there: it is not the game's.
        const to = img.memory && ins.rel && ins.immLen === 4 ? p + ins.len + img.b.readInt32LE(at + ins.imm) : 0;
        if (to < 0 || to > img.imageSize || img.memory && img.b[at] === 0xFF && img.b[at + 1] === 0x25) gs = true;
        for (let i = 0; i < ins.len; ++i) out.push(gs || out.length < skip ? '??' : img.b[at + i].toString(16).padStart(2, '0').toUpperCase());
        p += ins.len; at += ins.len;
    }
    return out.slice(0, 32).join(' ');
}

// The natives table for another build, by number: every native of the table given whose number stands in this exe, at the
// function it stands in. A new native has no name here, and how many cells one takes is taken over from the old build.
export function nativesFor(img, table) {
    const wanted = new Map(Object.entries(table.natives).map(([name, n]) => [BigInt(n.id), name])), found = new Map(), { b, text, functions: { start, end, length } } = img, delta = text.at - text.rva;
    for (let f = 0; f < length; ++f) for (let p = start[f] + delta, stop = end[f] + delta; p < stop && decode(b, p); p += ins.len)
        if (ins.immLen === 8 && !ins.rel) { const name = wanted.get(b.readBigUInt64LE(p + ins.imm)); if (name) found.set(name, found.has(name) && found.get(name) !== start[f] ? -1 : start[f]); }
    const natives = {}, gone = [];
    for (const [name, n] of Object.entries(table.natives)) if (found.has(name)) natives[name] = { ...n, rva: found.get(name) < 0 ? null : '0x' + found.get(name).toString(16).toUpperCase() }; else gone.push(name);
    return { table: { _about: `Made by tools/data/port-build.mjs from the table of build ${table.build.pe_timestamp}: names, parameters and cells are that build's, the natives and their places this one's. ${table._about ?? ''}`, build: { exe: table.build.exe, version: null, pe_timestamp: img.stamp }, natives }, gone };
}

// An instruction that names a piece of data, with the four bytes of the address left open: "48 8B 05 ?? ?? ?? ??", or null.
export function namingBytes(img, rva, len) {
    const at = img.off(rva);
    if (at < 0 || !decode(img.b, at) || ins.len !== len || !ins.rip || ins.dispLen !== 4) return null;
    return Array.from({ length: len }, (_, i) => i >= ins.disp && i < ins.disp + 4 ? '??' : img.b[at + i].toString(16).padStart(2, '0').toUpperCase()).join(' ');
}

const hex = (x, n = 8) => '0x' + x.toString(16).toUpperCase().padStart(n, '0');

// What a feature lacks on a build: [] when it has everything.
export function lacks(feature, build) {
    const out = [];
    for (const id of feature.needs) if (!build.at.has(id)) out.push(id);
    for (const id of feature.reads) if (!build.fields.has(id)) out.push(id);
    if (!feature.whole && !['same', 'checked'].includes(build.layout.get(feature.id))) out.push('structures');
    return out;
}

// The file of a build from what find() gave.
export function buildFrom(img, needs, result) {
    const build = { stamp: img.stamp, imageSize: img.ownSize, textEnd: img.text.rva + img.text.size, at: new Map(), fields: new Map(), layout: new Map(), why: new Map() };
    for (const { id, kind, skip } of needs.addresses) {
        const x = result.addresses[id];
        if (x?.state === 'found') build.at.set(id, { rva: x.rva, bytes: bytesAt(img, x.rva, kind, skip), seen: (x.seen ?? []).map(([rva, len]) => ({ rva, bytes: namingBytes(img, rva, len) })).filter(s => s.bytes) });
        else build.why.set(id, x ? x.why : 'the fingerprints do not have it: make them again (--learn)');
    }
    for (const { id } of needs.fields) {
        const x = result.offsets[id];
        if (x?.state === 'found') build.fields.set(id, { value: x.value, state: 'found' });
        else build.why.set(id, x ? x.why : 'the fingerprints do not have it: make them again (--learn)');
    }
    for (const f of needs.features) if (!f.whole) {
        let same = 0, moved = 0;
        const seen = new Set(), open = new Set();
        for (const id of f.needs) { const x = result.layout[id]; same += x?.same ?? 0; moved += x?.moved ?? 0; for (const d of x?.seen ?? []) seen.add(d); for (const d of x?.open ?? []) open.add(id + d); }
        // A few offsets that nothing shows are no reason to doubt, when all others stand: a structure that grew moves all behind it.
        build.layout.set(f.id, f.byHand ? 'unchecked' : moved ? 'moved' : same >= 4 && open.size * 20 <= Math.max(seen.size, 20) ? 'same' : 'unknown');
    }
    return build;
}

export function writeBuild(file, build, needs, note) {
    const o = [`// ${note}`, '// Do not mend an address here by guessing: a wrong one is worse than a missing one. docs/new-build.md says how.', `BUILD(${build.stamp}u, ${hex(build.imageSize)}, ${hex(build.textEnd)})`];
    for (const { id } of needs.addresses) { const x = build.at.get(id); o.push(x ? `AT(${id}, ${hex(x.rva)}, "${x.bytes}")` : `// AT(${id}): ${build.why.get(id)}`); }
    for (const { id } of needs.fields) { const x = build.fields.get(id); o.push(x ? `OFFSET(${id}, ${hex(x.value, 2)}, ${x.state})` : `// OFFSET(${id}): ${build.why.get(id)}`); }
    for (const f of needs.features) if (!f.whole) o.push(`LAYOUT(${f.id}, ${build.layout.get(f.id)})`);
    fs.writeFileSync(file, o.join('\n') + '\n');
}

// The same for an addon that is not built again: it reads this beside ViceHook.dll (addon/src/engine/builds/from_file.h).
export const runtimeName = stamp => `Auteur.build-${stamp}.txt`;
export function runtimeText(build, needs, note) {
    const o = ['AUTEUR BUILD FILE 1', `// ${note}`, `NEEDS ${needs.sum}`, `BUILD(${build.stamp}u, ${hex(build.imageSize)}, ${hex(build.textEnd)})`];
    for (const { id } of needs.addresses) {
        const x = build.at.get(id);
        if (!x) continue;
        o.push(`AT(${id}, ${hex(x.rva)}, "${x.bytes}")`);
        if (!x.bytes) for (const s of x.seen ?? []) o.push(`SEEN(${id}, ${hex(s.rva)}, "${s.bytes}")`);
    }
    for (const { id } of needs.fields) { const x = build.fields.get(id); if (x) o.push(`OFFSET(${id}, ${hex(x.value, 2)}, ${x.state})`); }
    for (const f of needs.features) if (!f.whole) o.push(`LAYOUT(${f.id}, ${build.layout.get(f.id)})`);
    const body = o.join('\n') + '\n';
    return body + `END ${sumOf(body)}\n`;
}

// The list of builds the addon is made with: every where_<timestamp>.h in the folder.
export function writeList(folder = FOLDER) {
    const stamps = fs.readdirSync(folder).map(f => /^where_(\d+)\.h$/.exec(f)?.[1]).filter(Boolean).sort();
    const o = ['// Written by tools/data/port-build.mjs: every build there is a file for.'];
    for (const s of stamps) o.push(`#define GTA_BUILD ${s}`, `#define GTA_BUILD_FILE "engine/builds/where_${s}.h"`, '#include "engine/builds/one.h"');
    fs.writeFileSync(path.join(folder, 'all.h'), o.join('\n') + '\n');
    return stamps;
}
