// Shows that a description the porting tool writes is chosen and used by the addon's own code, on an exe that is not the
// game's: an altered copy, with another timestamp and everything somewhere else (tools/port/scramble.mjs). Nothing is started
// or installed. It is NOT a test on a second build of the game. Needs Visual C++. First with the description compiled in, then
// with the same one withheld and read at run time from the file beside the addon, and with that file spoiled in every way.
//
//   node tools/data/port-try.mjs <the game's exe> [--level middle] [--seed 1] [--src <addon/src>]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { openImage } from '../port/image.mjs';
import { find } from '../port/match.mjs';
import { prove, readPrints } from './port-build.mjs';
import { readNeeds, readBuild, buildFrom, writeBuild, writeList, lacks, runtimeName, runtimeText, sumOf, FOLDER, PRINTS } from '../port/builds.mjs';

// The exe as it stands in memory at another address than it was made for: every section at its place, every pointer moved along.
function inMemory(img, base) {
    const out = Buffer.alloc(img.imageSize), by = base - img.base, dir = img.pe + 24 + 112 + 5 * 8;
    img.b.copy(out, 0, 0, 4096);
    for (const s of img.sections) img.b.copy(out, s.rva, s.at, s.at + Math.min(s.raw, s.size));
    for (let p = out.readUInt32LE(dir), end = p + out.readUInt32LE(dir + 4); p < end;) {
        const page = out.readUInt32LE(p), size = out.readUInt32LE(p + 4);
        if (!size) break;
        for (let q = p + 8; q < p + size; q += 2) { const x = out.readUInt16LE(q), a = page + (x & 0xFFF); if (x >> 12 === 10) out.writeBigUInt64LE(BigInt.asUintN(64, out.readBigUInt64LE(a) + by), a); }
        p += size;
    }
    return out;
}
const opt = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; };
const root = path.join(import.meta.dirname, '..', '..'), src = path.resolve(opt('src', path.join(root, 'addon/src')));
let bad = 0;
const check = (what, ok, detail = '') => { if (!ok) ++bad; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${detail ? ': ' + detail : ''}`); };

const exe = process.argv[2], level = opt('level', 'middle'), seed = Number(opt('seed', 1));
const img = openImage(exe), needs = readNeeds(), home = readBuild(path.join(FOLDER, `where_${img.stamp}.h`)), prints = readPrints();
const r = prove(img, home, needs, prints, level, seed), build = buildFrom(r.other, needs, r.result);
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-port-')), inc = path.join(dir, 'engine/builds');
try {
    fs.mkdirSync(inc, { recursive: true });
    fs.copyFileSync(path.join(FOLDER, `where_${img.stamp}.h`), path.join(inc, `where_${img.stamp}.h`));
    writeBuild(path.join(inc, `where_${r.other.stamp}.h`), build, needs, 'an altered copy');
    writeList(inc);
    fs.writeFileSync(path.join(dir, 'altered.exe'), r.copy.exe);
    const strange = Buffer.from(r.copy.exe);
    strange.writeUInt32LE(1234567, r.other.pe + 8);
    fs.writeFileSync(path.join(dir, 'strange.exe'), strange);

    const vswhere = path.join(process.env['ProgramFiles(x86)'] ?? '', 'Microsoft Visual Studio/Installer/vswhere.exe');
    const vs = spawnSync(vswhere, ['-latest', '-products', '*', '-requires', 'Microsoft.VisualStudio.Component.VC.Tools.x86.x64', '-property', 'installationPath'], { encoding: 'utf8' }).stdout?.trim();
    if (!vs) throw new Error('Visual C++ was not found');
    fs.writeFileSync(path.join(dir, 'make.bat'), `@call "${vs}\\VC\\Auxiliary\\Build\\vcvars64.bat" >nul\r\n@cl /nologo /std:c++17 /O2 /EHsc /MT /utf-8 /W3 /D_CRT_SECURE_NO_WARNINGS /I"${dir}" /I"${src}" /I"${path.join(root, 'upstream/vicehook/sdk/inc')}" /Fo"${dir}\\\\" /Fe"${dir}\\harness.exe" "${path.join(root, 'tools/port/harness.cpp')}" "${path.join(src, 'engine/builds.cpp')}"\r\n`);
    const made = spawnSync('cmd.exe', ['/d', '/c', path.join(dir, 'make.bat')], { encoding: 'utf8', cwd: dir });
    if (made.status) throw new Error('the harness does not compile:\n' + made.stdout + made.stderr);
    const run = (...a) => { const p = spawnSync(path.join(dir, 'harness.exe'), a, { encoding: 'utf8', maxBuffer: 1 << 24 }); if (p.status) throw new Error(`the harness ended with ${p.status}`); return JSON.parse(p.stdout); };

    const at = id => home.at.get(id).rva;
    const same = run(path.resolve(exe));
    check(`the game's own exe is build ${img.stamp}, and every part is on`, same.known && Object.values(same.parts).every(p => p[0]), `${same.on} of ${needs.features.length}`);
    check('every address is the one in its description', needs.addresses.every(a => same.at[a.id][0] === at(a.id) && same.at[a.id][1]));

    const other = run(path.join(dir, 'altered.exe'));
    const found = needs.addresses.filter(a => build.at.has(a.id));
    check(`the altered exe is taken for build ${r.other.stamp}`, other.known && other.image === r.other.imageSize && other.codeEnd !== same.codeEnd);
    check('no address is the same as at home', found.every(a => other.at[a.id][0] !== at(a.id)), `${found.length} found`);
    check('every address the addon uses there is the right one', found.every(a => other.at[a.id][0] === r.copy.truth(at(a.id))));
    check('its code fits what the description says stands there', found.every(a => other.at[a.id][1]));
    check('an address that was not found is nowhere, and never fits', needs.addresses.filter(a => !build.at.has(a.id)).every(a => other.at[a.id][0] >= 2 ** 62 && !other.at[a.id][1]), `${needs.addresses.length - found.length} not found`);
    check('every field the addon uses there is the right one', needs.fields.every(f => !build.fields.has(f.id) || other.fields[f.id] === r.copy.field(home.fields.get(f.id).value)), `${build.fields.size} of ${needs.fields.length} found`);
    const agree = needs.features.filter(f => Boolean(other.parts[f.id][0]) === !lacks(f, build).length);
    check('the addon has the same parts on as the tool\'s report', agree.length === needs.features.length, `${other.on} on, ${needs.features.length - other.on} off`);
    const lacking = needs.features.filter(f => !other.parts[f.id][0]);
    check('each part that is off says what is missing', lacking.length > 0 && lacking.every(f => other.parts[f.id][1].includes(String(r.other.stamp))), lacking[0] && other.parts[lacking[0].id][1]);

    const victim = needs.features.find(f => other.parts[f.id][0] && f.needs.some(id => needs.addresses.find(a => a.id === id).kind === 'fn')), fn = victim.needs.find(id => needs.addresses.find(a => a.id === id).kind === 'fn');
    const spoiled = run(path.join(dir, 'altered.exe'), (build.at.get(fn).rva + 8).toString(16));
    check(`with one byte of ${fn} changed, "${victim.id}" goes off and says why`, !spoiled.parts[victim.id][0] && spoiled.parts[victim.id][1].includes(fn), spoiled.parts[victim.id][1]);

    // The way without a compiler: the addon does not know the build, and reads its description from the file beside it.
    process.env.AUTEUR_WITHHOLD_BUILD = '1';
    const altered = path.join(dir, 'altered.exe'), file = path.join(dir, runtimeName(r.other.stamp)), tried = path.join(dir, `Auteur.tried-${r.other.stamp}.txt`), text = runtimeText(build, needs, 'an altered copy');
    const read = (t, ...a) => { fs.rmSync(tried, { force: true }); fs.rmSync(file, { force: true }); if (t !== null) fs.writeFileSync(file, t); return run(altered, ...a); };
    const off = x => !x.known && Object.values(x.parts).every(p => !p[0]) && Object.values(x.at).every(a => a[0] >= 2 ** 62), resum = t => { const body = t.slice(0, t.lastIndexOf('END ')); return body + `END ${sumOf(body)}\n`; };
    const without = read(null);
    check('withheld and without a file, every part is off', off(without) && /game\.adapt/.test(without.why), without.why);
    const live = read(text);
    check('with the file, every address, field and part is what the compiled description gives', live.known && live.from === 'file' && JSON.stringify([live.at, live.fields, Object.values(live.parts).map(p => p[0])]) === JSON.stringify([other.at, other.fields, Object.values(other.parts).map(p => p[0])]), `${live.on} parts on${live.why ? ', ' + live.why : ''}`);
    const again = run(altered), on = needs.features.filter(f => live.parts[f.id][0]);
    check('a game that ended right after the first use leaves those parts off the next time, and says so', on.length > 0 && on.every(f => !again.parts[f.id][0] && /ended right after/.test(again.parts[f.id][1])), again.parts[on[0]?.id]?.[1]);
    fs.rmSync(tried, { force: true });
    run(altered, '--leave');
    const calm = run(altered, '--leave');
    check('a game that was left in the ordinary way does not', on.every(f => calm.parts[f.id][0]));
    const data = victim => needs.features.find(f => live.parts[f.id][0] && f.needs.includes(victim)), seenIds = needs.addresses.filter(a => a.kind === 'data' && build.at.get(a.id)?.seen.length && data(a.id)), pick = seenIds[0], part = pick && data(pick.id);
    if (pick) {
        const moved = read(resum(text.replace(new RegExp(`(AT\\(${pick.id}, )0x(\\w+)`), (_, a, x) => a + '0x' + (parseInt(x, 16) + 8).toString(16).toUpperCase().padStart(8, '0'))));
        check(`data eight bytes beside its place (${pick.id}) is not used: no instruction names it`, moved.known && !moved.parts[part.id][0] && moved.parts[part.id][1].includes(pick.id), moved.parts[part.id][1]);
        const bare = read(resum(text.split('\n').filter(l => !l.startsWith(`SEEN(${pick.id},`)).join('\n')));
        check('data without such an instruction is not used either', bare.known && !bare.parts[part.id][0]);
    }
    const lines = text.split('\n'), swap = (from, to) => resum(text.replace(from, to));
    const code = needs.addresses.find(x => x.kind !== 'data' && build.at.get(x.id)).id;  // one that was found in this copy
    for (const [what, t, why] of [
        ['one number changed', text.replace(/OFFSET\((\w+), 0x\w+/, 'OFFSET($1, 0x44'), /sum/], ['the end cut off', text.slice(0, text.length >> 1), /end is missing/], ['something after the end', text + 'x\n', /end is missing/], ['nothing in it', '', /not a file/],
        ['made for another Auteur', swap(/NEEDS 0x\w{8}/, 'NEEDS 0x00000000'), /another version/], ['for another build', swap(`BUILD(${r.other.stamp}u`, 'BUILD(1234567u'), /not the build/], ['from an exe of another size', swap(/(BUILD\(\d+u, )0x\w+/, '$10x20000000'), /made from an exe/],
        ['a line nobody knows', swap('LAYOUT(', 'PATCH(x, 1)\nLAYOUT('), /not understood/], ['a name twice', resum(lines.toSpliced(5, 0, lines[4]).join('\n')), /twice/], ['a name that is not one', swap(`AT(${code}`, `AT(${code}_x`), /not understood/],
        ['a routine outside the code', swap(new RegExp(`(AT\\(${code}, )0x\\w+`), `$10x${(r.other.imageSize - 64).toString(16).toUpperCase().padStart(8, '0')}`), /not where/], ['data in the code', swap(new RegExp(`(AT\\(${pick?.id ?? 'ecs_types'}, )0x\\w+`), '$10x00002000'), /not where/],
        ['a layout "checked" by a file', swap(/, unchecked\)/, ', checked)'), /no such word/],
        ['routines of another exe', resum(text.replace(/^(AT\(\w+, 0x)(\w+)(, "\w)/gm, (_, a, x, c) => a + (parseInt(x, 16) + 1).toString(16).toUpperCase().padStart(8, '0') + c)), /stand in this game/],
    ]) { const x = read(t); check(`refused as a whole: ${what}`, off(x) && why.test(x.why), x.why.replace(/^.*not used: |\. await game.*$/g, '')); }

    // The whole way as an agent takes it, game.adapt(), with the addon's own code behind a pipe that is made up: once with the
    // exe on the disk, once with a copy of the memory only. (The altered copy has the old list of its pointers, so it is not moved
    // to another address in memory; that is tried on the game's own exe below.)
    const { adapt, learnPrints } = await import('../../mcp/adapt.mjs');
    const memory = path.join(dir, 'memory.bin'), base = r.other.base;
    for (const how of ['the exe on the disk', 'a copy of the memory']) {
        for (const f of fs.readdirSync(dir)) if (/^Auteur\./.test(f)) fs.rmSync(path.join(dir, f));
        const disk = how.includes('disk');
        let instance = 1, reloads = 0;
        const answers = {
            'build.parts': () => ({ value: run(altered, '--leave').report }), reload: () => { ++reloads; return { reloading: true }; },
            'build.source': () => ({ value: { process: process.execPath, image: disk ? altered : null, base: '0x' + base.toString(16), stamp: r.other.stamp, size: r.other.imageSize } }),
            'build.dump': () => { fs.writeFileSync(memory, inMemory(r.other, base)); return { value: { state: 'done', file: memory } }; },
        };
        const bridge = { hello: null, close() { this.hello = null; }, async connect() { this.hello ??= { game_build: r.other.stamp, mods_dir: dir, pid: 1, instance: ++instance }; }, async request(op) { return answers[op](); } };
        const refused = await adapt(bridge, { nativesDir: dir }).then(() => null, e => e);
        if (!fs.existsSync(PRINTS)) throw new Error('no fingerprints');
        if (disk) check('without fingerprints of an earlier build it stops and says how to get them', refused === null || refused.code === 'NO_PRINTS', refused?.code ?? 'this checkout has some');
        for (const f of fs.readdirSync(dir)) if (/^Auteur\./.test(f) || /^natives-/.test(f)) fs.rmSync(path.join(dir, f));
        fs.copyFileSync(PRINTS, path.join(dir, `Auteur.prints-${img.stamp}-${needs.sum.slice(2)}.json.gz`));
        reloads = 0;
        const a = await adapt(bridge, { nativesDir: dir }), end = run(altered, '--leave'), natives = JSON.parse(fs.readFileSync(path.join(dir, `natives-${r.other.stamp}.json`), 'utf8'));
        check(`game.adapt with ${how}: the addon has the parts on that the tool finds, after one reload`, a.state === 'adapted' && a.from === 'file' && a.parts.on === live.on && reloads === 1 && JSON.stringify([end.at, end.fields]) === JSON.stringify([live.at, live.fields]), `${a.made.addresses} addresses, ${a.parts.on} parts on, ${(a.ms / 1000).toFixed(0)} s`);
        check('the natives have a table for this build, each at its place there', natives.build.pe_timestamp === r.other.stamp && Object.keys(natives.natives).length > 6000, `${Object.keys(natives.natives).length} natives`);
        check('a second call finds nothing to do', (await adapt(bridge, { nativesDir: dir })).state === 'known' && !fs.existsSync(memory));
        if (disk) {
            // The build after this one: fingerprints of a build that is itself known only from its file.
            const taken = await learnPrints(Object.assign(bridge, {})), next = path.join(dir, taken.file ? path.basename(taken.file) : 'none');
            check('fingerprints can be taken of a build that was adapted to', taken.state === 'taken' && fs.existsSync(next), taken.why ?? `${taken.functions} functions`);
        }
    }
    const away = openImage(inMemory(img, 0x7FF6C1230000n), { memory: '0x7FF6C1230000' }), fromMemory = runtimeText(buildFrom(away, needs, find(away, prints)), needs, ''), fromDisk = runtimeText(buildFrom(img, needs, find(img, prints)), needs, '');
    check('from the game\'s memory, where every pointer was moved along, comes the same as from its exe', fromMemory === fromDisk);
    delete process.env.AUTEUR_WITHHOLD_BUILD;

    const none = run(path.join(dir, 'strange.exe'));
    check('a build without a description: every part off, no address used, no crash', !none.known && Object.values(none.parts).every(p => !p[0] && p[1].includes('1234567')) && Object.values(none.at).every(a => a[0] >= 2 ** 62 && !a[1]), none.why);
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
console.log(bad ? `${bad} failed` : 'all passed');
process.exitCode = bad ? 1 : 0;
