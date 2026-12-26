// The files that say what Auteur needs (needs.h) and where it stands in a build (where_<timestamp>.h): read and written.
import fs from 'node:fs';
import path from 'node:path';
import { decode, ins } from './x86.mjs';
import { functionAt } from './image.mjs';

export const FOLDER = path.join(import.meta.dirname, '../../addon/src/engine/builds');
export const PRINTS = path.join(import.meta.dirname, 'fingerprints.json.gz');

export function readNeeds(file = path.join(FOLDER, 'needs.h')) {
    const text = fs.readFileSync(file, 'utf8'), addresses = [], fields = [], features = new Map();
    for (const line of text.split('\n')) {
        let m;
        if ((m = /^ADDRESS\((\w+), (fn|code|data), (\d+), "(.*)"\)/.exec(line))) addresses.push({ id: m[1], kind: m[2], skip: Number(m[3]), what: m[4] });
        else if ((m = /^FIELD\((\w+), "(.*?)", "(.*)"\)/.exec(line))) fields.push({ id: m[1], from: m[2].split(' ').filter(Boolean), what: m[3] });
        else if ((m = /^FEATURE\((\w+), (whole|part|byhand), "(.*)"\)/.exec(line))) features.set(m[1], { id: m[1], whole: m[2] === 'whole', byHand: m[2] === 'byhand', what: m[3], needs: [], reads: [] });
        else if ((m = /^NEED\((\w+), (\w+)\)/.exec(line))) features.get(m[1]).needs.push(m[2]);
        else if ((m = /^READS\((\w+), (\w+)\)/.exec(line))) features.get(m[1]).reads.push(m[2]);
    }
    return { addresses, fields, features: [...features.values()] };
}

export function readBuild(file) {
    const out = { stamp: 0, imageSize: 0, textEnd: 0, at: new Map(), fields: new Map(), layout: new Map() };
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
        let m;
        if ((m = /^BUILD\((\d+)u, (0x\w+), (0x\w+)\)/.exec(line))) [out.stamp, out.imageSize, out.textEnd] = m.slice(1).map(Number);
        else if ((m = /^AT\((\w+), (0x\w+), "(.*?)"\)/.exec(line))) out.at.set(m[1], { rva: Number(m[2]), bytes: m[3] });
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
    const build = { stamp: img.stamp, imageSize: img.imageSize, textEnd: img.text.rva + img.text.size, at: new Map(), fields: new Map(), layout: new Map(), why: new Map() };
    for (const { id, kind, skip } of needs.addresses) {
        const x = result.addresses[id];
        if (x?.state === 'found') build.at.set(id, { rva: x.rva, bytes: bytesAt(img, x.rva, kind, skip) });
        else build.why.set(id, x ? x.why : 'the fingerprints do not have it: make them again (--learn)');
    }
    for (const { id } of needs.fields) {
        const x = result.offsets[id];
        if (x?.state === 'found') build.fields.set(id, { value: x.value, state: 'found' });
        else build.why.set(id, x ? x.why : 'the fingerprints do not have it: make them again (--learn)');
    }
    for (const f of needs.features) if (!f.whole) {
        let same = 0, moved = 0;
        for (const id of f.needs) { same += result.layout[id]?.same ?? 0; moved += result.layout[id]?.moved ?? 0; }
        build.layout.set(f.id, f.byHand ? 'unchecked' : moved ? 'moved' : same >= 4 ? 'same' : 'unknown');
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

// The list of builds the addon is made with: every where_<timestamp>.h in the folder.
export function writeList(folder = FOLDER) {
    const stamps = fs.readdirSync(folder).map(f => /^where_(\d+)\.h$/.exec(f)?.[1]).filter(Boolean).sort();
    const o = ['// Written by tools/data/port-build.mjs: every build there is a file for.'];
    for (const s of stamps) o.push(`#define GTA_BUILD ${s}`, `#define GTA_BUILD_FILE "engine/builds/where_${s}.h"`, '#include "engine/builds/one.h"');
    fs.writeFileSync(path.join(folder, 'all.h'), o.join('\n') + '\n');
    return stamps;
}
