// The porting tool on an exe made here, out of nothing of the game's: learned, moved about, changed, and found again.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { decode, ins } from '../port/x86.mjs';
import { openImage } from '../port/image.mjs';
import { learn, find } from '../port/match.mjs';
import { scramble, random } from '../port/scramble.mjs';
import { readNeeds, readBuild, bytesAt, buildFrom, writeBuild, writeList, nativesFor, lacks, FOLDER, PRINTS } from '../port/builds.mjs';
import { setRunningBuild, dataFor, dataReport, useDataFolder } from '../../mcp/knowledge/build_data.mjs';

test('the decoder reads known instructions: length, displacement, immediate', () => {
    // bytes, displacement [at, length], immediate [at, length], relative
    const known = [
        ['c3'], ['48895c2408', [4, 1]], ['488b0578563412', [3, 4]], ['e878563412', , [1, 4], true], ['7510', , [1, 1], true], ['0f8478563412', , [2, 4], true],
        ['48b88877665544332211', , [2, 8]], ['4881ec80010000', , [3, 4]], ['c7831002000001000000', [2, 4], [6, 4]], ['f6432001', [2, 1], [3, 1]], ['f7d8'],
        ['0fb68010020000', [3, 4]], ['f30f104320', [4, 1]], ['c5f8280d00100000', [4, 4]], ['410f1f840000000000', [5, 4]], ['66c743081234', [3, 1], [4, 2]], ['ff9088020000', [2, 4]],
        ['420fb6840810020000', [5, 4]], ['65488b042558000000', [5, 4]], ['c20800', , [1, 2]], ['0fba e01f'.replace(' ', ''), , [3, 1]],
    ];
    for (const [hex, disp, imm, rel = false] of known) {
        const b = Buffer.concat([Buffer.from(hex, 'hex'), Buffer.alloc(16, 0xCC)]);
        assert.ok(decode(b, 0), hex);
        assert.equal(ins.len, hex.length / 2, hex + ' length');
        assert.deepEqual([ins.dispLen ? [ins.disp, ins.dispLen] : undefined, ins.immLen ? [ins.imm, ins.immLen] : undefined, ins.rel], [disp, imm, rel], hex);
    }
    assert.equal(decode(Buffer.concat([Buffer.from([0x06]), Buffer.alloc(16)]), 0), false, 'an opcode 64-bit code has not');
});

// An exe with 500 functions, strings and globals. f(i) gives the address of function i.
const NATIVE = 0x1122334455667788n;
function makeExe() {
    const rnd = random(77), pick = a => a[Math.floor(rnd() * a.length)], n = 500, TEXT = 0x1000, RDATA = 0x100000, DATA = 0x120000, PDATA = 0x130000;
    const text = Buffer.alloc(0x60000, 0xCC), rdata = Buffer.alloc(0x8000), data = Buffer.alloc(0x8000), pdata = Buffer.alloc(0x4000), start = [], end = [], calls = [];
    for (let i = 0; i < 300; ++i) rdata.write(`text number ${i} of ${Math.floor(rnd() * 1e6)}`, i * 64, 'latin1');
    let at = 0;
    const put = (...x) => { for (const v of x) text[at++] = v; }, i32 = v => { text.writeInt32LE(v | 0, at); at += 4; };
    for (let f = 0; f < n; ++f) {
        at = Math.ceil(at / 16) * 16 + 16 * Math.floor(rnd() * 2);
        start.push(TEXT + at);
        put(0x48, 0x83, 0xEC, 0x28);
        if (f === 7) { put(0x48, 0xB8); text.writeBigUInt64LE(NATIVE, at); at += 8; }
        for (let k = 25 + Math.floor(rnd() * 60); k > 0; --k) [
            () => { put(0xE8); calls.push([at, Math.floor(rnd() * n)]); i32(0); },
            () => { put(0x48, 0x8D, 0x0D); i32(RDATA + 64 * Math.floor(rnd() * 300) - (TEXT + at + 4)); },
            () => { put(0x48, 0x8B, 0x05); i32(DATA + 16 * Math.floor(rnd() * 400) - (TEXT + at + 4)); },
            () => { put(0x48, 0x8B, pick([0x83, 0x8B, 0x93])); i32(0x80 + 8 * Math.floor(rnd() * 200)); },
            () => { put(0x89, pick([0x43, 0x4B, 0x53]), 8 * Math.floor(rnd() * 12)); },
            () => { put(0x05); i32(rnd() * 2 ** 31); }, () => { put(0x48, 0x01, 0xD8); }, () => { put(0x0F, 0xAF, 0xC1); }, () => { put(0x85, 0xC0, 0x74, 0x02, 0x33, 0xC0); },
            () => { put(0xF3, 0x0F, 0x10, 0x43, 0x20); }, () => { put(0x48, 0xC1, 0xE0, 1 + Math.floor(rnd() * 30)); }, () => { put(0x33, 0xD2); },
        ][Math.floor(rnd() * 12)]();
        put(0x48, 0x83, 0xC4, 0x28, 0xC3);
        end.push(TEXT + at);
    }
    for (const [p, f] of calls) text.writeInt32LE(start[f] - (TEXT + p + 4), p);
    start.forEach((s, i) => { pdata.writeUInt32LE(s, i * 12); pdata.writeUInt32LE(end[i], i * 12 + 4); pdata.writeUInt32LE(RDATA, i * 12 + 8); });
    const head = Buffer.alloc(0x400), pe = 0x80, sections = [['.text', TEXT, text], ['.rdata', RDATA, rdata], ['.data', DATA, data], ['.pdata', PDATA, pdata]];
    head.writeUInt16LE(0x5A4D, 0); head.writeUInt32LE(pe, 0x3C); head.writeUInt32LE(0x4550, pe); head.writeUInt16LE(0x8664, pe + 4); head.writeUInt16LE(4, pe + 6); head.writeUInt32LE(4242, pe + 8); head.writeUInt16LE(240, pe + 20);
    head.writeBigUInt64LE(0x140000000n, pe + 48); head.writeUInt32LE(0x140000, pe + 80); head.writeUInt32LE(PDATA, pe + 24 + 112 + 24); head.writeUInt32LE(n * 12, pe + 24 + 112 + 28);
    let raw = head.length;
    sections.forEach(([name, rva, body], i) => { const p = pe + 24 + 240 + i * 40; head.write(name, p, 'latin1'); for (const [o, v] of [[8, body.length], [12, rva], [16, body.length], [20, raw]]) head.writeUInt32LE(v, p + o); raw += body.length; });
    return { exe: Buffer.concat([head, ...sections.map(s => s[2])]), f: i => start[i] };
}
const made = makeExe(), home = openImage(made.exe), ids = Array.from({ length: 40 }, (_, i) => i * 11 + 3);
const wanted = ids.map(i => ({ id: 'fn' + i, kind: 'fn', rva: made.f(i) })), prints = JSON.parse(JSON.stringify(learn(home, wanted)));
const judge = copy => {
    const r = find(openImage(copy.exe), prints), out = { found: 0, wrong: [], result: r };
    for (const w of wanted) { const x = r.addresses[w.id]; if (x?.state === 'found') { if (x.rva === copy.truth(w.rva)) ++out.found; else out.wrong.push(w.id); } }
    return out;
};

test('the fingerprints hold no address: learned where everything stands elsewhere, they are the same', () => {
    const copy = scramble(home, { seed: 9, stamp: 5 }), there = openImage(copy.exe), at = w => copy.truth(w.rva);
    assert.ok(wanted.filter(w => at(w) !== w.rva).length > 35);
    const again = JSON.parse(JSON.stringify(learn(there, wanted.map(w => ({ ...w, rva: at(w) })))));
    for (const { id } of wanted) {
        const [a, b] = [prints, again].map(p => p.nodes.find(n => n.id === id));
        for (const k of ['words', 'values', 'known', 'sole']) assert.deepEqual(b[k], a[k], `${id} ${k}`);
        assert.deepEqual(new Set(b.grams), new Set(a.grams), `${id} grams`);
    }
});

test('what was learned is found in the same exe, and in copies where everything stands elsewhere', () => {
    assert.equal(judge({ exe: made.exe, truth: a => a }).found, wanted.length);
    for (const seed of [1, 2, 3]) {
        const copy = scramble(home, { seed, stamp: 5 }), r = judge(copy);
        assert.ok(wanted.filter(w => copy.truth(w.rva) !== w.rva).length > 35, 'the copy has them elsewhere');
        assert.deepEqual([r.found, r.wrong], [wanted.length, []]);
    }
});

test('in copies whose code is changed as well: most are found, none is wrong, and one that is gone is not found', () => {
    for (const seed of [4, 5, 6]) {
        const gone = [made.f(ids[seed]), made.f(ids[seed + 9])], copy = scramble(home, { seed, stamp: 6, edited: 0.5, depth: 0.06, fields: true, gone }), r = judge(copy);
        assert.deepEqual(r.wrong, []);
        assert.ok(r.found >= 30, `${r.found} found`);
        for (const k of [seed, seed + 9]) assert.notEqual(r.result.addresses['fn' + ids[k]]?.state, 'found');
    }
});

test('an exe that has nothing of it gives nothing, and what is no exe is refused', () => {
    const other = Buffer.from(made.exe);
    for (let p = 0x400; p < 0x60400; ++p) if (other[p] !== 0xCC) other[p] = 0x90;
    assert.equal(Object.values(find(openImage(other), prints).addresses).filter(x => x.state === 'found').length, 0);
    assert.throws(() => openImage(Buffer.alloc(4096)), /not an exe/);
});

test('a native is found by its number; one the exe has not is left out', () => {
    const table = { build: { exe: 'x', pe_timestamp: 1 }, natives: { A: { id: '0x' + NATIVE.toString(16), args: 2 }, B: { id: '0x99', args: 0 } } }, r = nativesFor(home, table);
    assert.deepEqual([Object.keys(r.table.natives), Number(r.table.natives.A.rva), r.table.natives.A.args, r.table.build.pe_timestamp, r.gone], [['A'], made.f(7), 2, 4242, ['B']]);
});

test('a description is written and read back, a missing address is a remark and switches its part off', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'port-test-'));
    try {
        const needs = { addresses: [{ id: 'one', kind: 'fn', skip: 0 }, { id: 'two', kind: 'fn', skip: 0 }], fields: [{ id: 'size', from: ['one'] }], features: [{ id: 'a', whole: true, needs: ['one'], reads: ['size'] }, { id: 'b', whole: true, needs: ['one', 'two'], reads: [] }, { id: 'c', whole: false, needs: ['one'], reads: [] }] };
        const built = buildFrom(home, needs, { addresses: { one: { state: 'found', rva: made.f(1) }, two: { state: 'ambiguous', why: 'two are alike' } }, offsets: { size: { state: 'found', value: 0x90 } }, layout: { one: { same: 1, moved: 0 } } });
        writeBuild(path.join(dir, 'where_4242.h'), built, needs, 'a test');
        assert.deepEqual(writeList(dir), ['4242']);
        const text = fs.readFileSync(path.join(dir, 'where_4242.h'), 'utf8'), back = readBuild(path.join(dir, 'where_4242.h'));
        assert.match(text, /^\/\/ AT\(two\): two are alike$/m);
        assert.deepEqual([back.stamp, back.at.get('one').rva, back.at.has('two'), back.fields.get('size').value], [4242, made.f(1), false, 0x90]);
        assert.deepEqual(needs.features.map(f => lacks(f, back)), [[], ['two'], ['structures']]);
        assert.match(fs.readFileSync(path.join(dir, 'all.h'), 'utf8'), /where_4242\.h/);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

test('the tables of the addon fit together: every need has a name, every name a user, every build its bytes', () => {
    const needs = readNeeds(), names = new Set([...needs.addresses, ...needs.fields].map(x => x.id)), prints = fs.existsSync(PRINTS) ? JSON.parse(zlib.gunzipSync(fs.readFileSync(PRINTS))) : null;
    assert.equal(names.size, needs.addresses.length + needs.fields.length, 'no name twice');
    for (const f of needs.features) for (const id of [...f.needs, ...f.reads]) assert.ok(names.has(id), `${f.id} needs ${id}`);
    for (const f of needs.fields) for (const id of f.from) assert.ok(/^(@[0-9A-F]+|live)$/i.test(id) || needs.addresses.some(a => a.id === id.replace('=', '')), `${f.id} is read from ${id}`);
    for (const h of needs.hooks) assert.ok(needs.addresses.some(a => a.id === h.id), `a hook at ${h.id}`);
    const builds = fs.readdirSync(FOLDER).filter(f => /^where_\d+\.h$/.test(f));
    // The fingerprints are made on each machine, so a fresh clone has none.
    if (prints) assert.ok(builds.includes(`where_${prints.from}.h`));
    for (const f of builds) {
        const b = readBuild(path.join(FOLDER, f));
        assert.equal(f, `where_${b.stamp}.h`);
        for (const [id, x] of b.at) { assert.ok(names.has(id), `${f}: ${id}`); assert.ok(x.rva < b.imageSize); assert.equal(Boolean(x.bytes), needs.addresses.find(a => a.id === id).kind !== 'data', `${f}: ${id} bytes`); }
        assert.ok(fs.readFileSync(path.join(FOLDER, 'all.h'), 'utf8').includes(f));
    }
    if (!prints) return;
    // The finding must not be told an answer: no address of the known build stands in the fingerprints.
    const known = new Set([...readBuild(path.join(FOLDER, `where_${prints.from}.h`)).at.values()].map(x => x.rva).filter(x => x > 0x10000)), numbers = [];
    const walk = x => { if (typeof x === 'number') { if (known.has(x)) numbers.push(x); } else if (x && typeof x === 'object') Object.values(x).forEach(walk); };
    walk(prints);
    assert.deepEqual(numbers, []);
    assert.equal(bytesAt(home, made.f(1), 'data'), '');
});

test('data of a build: the running build\'s own set, else another with a note, and never a strict one', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'port-data-'));
    try {
        for (const f of ['clips-1794606036.json', 'native-meta-1794606036.json']) fs.writeFileSync(path.join(dir, f), '{}');
        fs.mkdirSync(path.join(dir, '1800000000/scripts'), { recursive: true });
        useDataFolder(dir);
        setRunningBuild(1794606036);
        assert.deepEqual([dataFor('clips').same, dataFor('clips').note, dataFor('native-meta').same], [true, null, true]);
        setRunningBuild(1800000000);
        assert.deepEqual([dataFor('clips').build, dataFor('clips').same], ['1794606036', false]);
        assert.match(dataFor('clips').note, /1800000000/);
        assert.deepEqual([dataFor('scripts').same, path.relative(dir, dataFor('scripts').file).replace(/\\/g, '/')], [true, '1800000000/scripts']);
        assert.equal(dataFor('native-meta').build, null, 'what a native takes is not carried over');
        fs.writeFileSync(path.join(dir, 'clips-1800000000.json'), '{}');
        assert.equal(dataFor('clips').same, true);
        assert.equal(dataReport()['venues-seen'].build, null);
    } finally { useDataFolder(null); setRunningBuild(null); fs.rmSync(dir, { recursive: true, force: true }); }
});

test('sections a layer put behind the game\'s own are not taken for the game\'s', () => {
    // Four sections as made here, then the relocations, one more that is dropped after loading, and with extra one that stays.
    const exe = extra => {
        const b = Buffer.from(made.exe), pe = b.readUInt32LE(0x3C), at = pe + 24 + b.readUInt16LE(pe + 20) + 40 * b.readUInt16LE(pe + 6), size = b.readUInt32LE(pe + 80);
        [['.reloc', 0x42000040], ['.last', 0xC2000040], ...(extra ? [['.more', 0xC0000040]] : [])].forEach(([name, flags], i, all) => {
            b.fill(0, at + i * 40, at + i * 40 + 40); b.write(name, at + i * 40, 'latin1');
            b.writeUInt32LE(0x100, at + i * 40 + 8); b.writeUInt32LE(size + i * 0x1000, at + i * 40 + 12); b.writeUInt32LE(flags, at + i * 40 + 36);
            b.writeUInt16LE(b.readUInt16LE(pe + 6) + 1, pe + 6); b.writeUInt32LE(size + (all.length) * 0x1000, pe + 80);
        });
        b.writeUInt32LE(size, pe + 24 + 112 + 5 * 8); b.writeUInt32LE(0x100, pe + 24 + 112 + 5 * 8 + 4);
        return [openImage(b), size];
    };
    const [plain, size] = exe(false), [more] = exe(true);
    assert.deepEqual([home.ownSize, plain.ownSize, plain.imageSize], [home.imageSize, size + 0x2000, size + 0x2000]);
    assert.deepEqual([more.ownSize, more.imageSize], [size + 0x2000, size + 0x3000]);
    assert.equal(buildFrom(more, { addresses: [], fields: [], features: [] }, { addresses: {}, fields: {}, layouts: {} }).imageSize, size + 0x2000, 'and the description says the size of the game\'s own');
});
