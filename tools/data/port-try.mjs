// Shows that a description the porting tool writes is chosen and used by the addon's own code, on an exe that is not the
// game's: an altered copy, with another timestamp and everything somewhere else (tools/port/scramble.mjs). Nothing is started
// or installed. It is NOT a test on a second build of the game. Needs Visual C++.
//
//   node tools/data/port-try.mjs <the game's exe> [--level middle] [--seed 1] [--src <addon/src>]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { openImage } from '../port/image.mjs';
import { prove, readPrints } from './port-build.mjs';
import { readNeeds, readBuild, buildFrom, writeBuild, writeList, lacks, FOLDER } from '../port/builds.mjs';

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
    const off = needs.features.filter(f => !other.parts[f.id][0]);
    check('each part that is off says what is missing', off.length > 0 && off.every(f => other.parts[f.id][1].includes(String(r.other.stamp))), off[0] && other.parts[off[0].id][1]);

    const victim = needs.features.find(f => other.parts[f.id][0] && f.needs.some(id => needs.addresses.find(a => a.id === id).kind === 'fn')), fn = victim.needs.find(id => needs.addresses.find(a => a.id === id).kind === 'fn');
    const spoiled = run(path.join(dir, 'altered.exe'), (build.at.get(fn).rva + 8).toString(16));
    check(`with one byte of ${fn} changed, "${victim.id}" goes off and says why`, !spoiled.parts[victim.id][0] && spoiled.parts[victim.id][1].includes(fn), spoiled.parts[victim.id][1]);

    const none = run(path.join(dir, 'strange.exe'));
    check('a build without a description: every part off, no address used, no crash', !none.known && Object.values(none.parts).every(p => !p[0] && p[1].includes('1234567')) && Object.values(none.at).every(a => a[0] >= 2 ** 62 && !a[1]), none.why);
} finally { fs.rmSync(dir, { recursive: true, force: true }); }
console.log(bad ? `${bad} failed` : 'all passed');
process.exitCode = bad ? 1 : 0;
