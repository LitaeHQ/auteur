// Finds everything Auteur needs in another build of the game, and writes the file the addon chooses by the exe's own
// timestamp. docs/new-build.md has the whole procedure.
//
//   node tools/data/port-build.mjs <the game's exe>                 finds; writes where_<timestamp>.h, all.h, the table of natives and a report
//   node tools/data/port-build.mjs <exe> --out <folder>             the same into a folder, the addon is left alone
//   node tools/data/port-build.mjs <exe> --check                    finds in a build that has a file, and compares. Writes nothing
//   node tools/data/port-build.mjs <exe> --prove [--seeds 1,2] [--level middle]   the same on altered copies (in memory)
//   node tools/data/port-build.mjs <exe> --learn                    makes the fingerprints again from a build that has a file
//
// The finding itself sees the fingerprints and the exe, never an address of another build.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { openImage } from '../port/image.mjs';
import { learn, find } from '../port/match.mjs';
import { scramble, random } from '../port/scramble.mjs';
import { FOLDER, PRINTS, readNeeds, readBuild, buildFrom, writeBuild, writeList, lacks, nativesFor } from '../port/builds.mjs';

export const LEVELS = {
    moved: {},
    light: { edited: 0.15, depth: 0.04, fields: true },
    middle: { edited: 0.4, depth: 0.08, fields: true },
    hard: { edited: 0.8, depth: 0.15, fields: true },
    gone: { edited: 0.3, depth: 0.06, fields: true, gone: 12 },
    many: { edited: 0.3, depth: 0.06, fields: true, gone: 60 },
    extreme: { edited: 1, depth: 0.3, fields: true },
};
export const readPrints = (file = PRINTS) => {
    if (!fs.existsSync(file)) throw new Error(`No fingerprints on this machine (${file}). They are made from the exe of a build Auteur knows: node tools/data/port-build.mjs <that exe> --learn`);
    return JSON.parse(zlib.gunzipSync(fs.readFileSync(file)));
};
const hex = x => '0x' + x.toString(16).toUpperCase();

// What was found against what is true. truth(id) and field(id): the right answer, null when there is none any more.
export function judge(needs, result, truth, field) {
    const out = { found: 0, of: 0, wrong: [], missed: [], fields: 0, fieldsOf: 0, fieldsWrong: [], fieldsMissed: [] };
    for (const { id } of needs.addresses) {
        const x = result.addresses[id], t = truth(id);
        if (t !== null) ++out.of;
        if (x?.state === 'found') { if (x.rva === t) ++out.found; else out.wrong.push(id + (t === null ? ' (gone)' : '')); } else if (t !== null) out.missed.push(id);
    }
    for (const { id } of needs.fields) {
        const x = result.offsets[id];
        ++out.fieldsOf;
        if (x?.state === 'found') { if (x.value === field(id)) ++out.fields; else out.fieldsWrong.push(id); } else out.fieldsMissed.push(id);
    }
    return out;
}

// One altered copy of a build that has a file: made, searched, judged.
export function prove(img, home, needs, prints, level, seed) {
    const { gone = 0, ...how } = LEVELS[level], rnd = random(seed * 977 + 13);
    const functions = needs.addresses.filter(a => a.kind === 'fn').map(a => [rnd(), home.at.get(a.id).rva]).sort((a, b) => a[0] - b[0]).slice(0, gone).map(x => x[1]);
    const copy = scramble(img, { ...how, seed, gone: functions, stamp: 1000000 + seed }), other = openImage(copy.exe);
    const result = find(other, prints), at = id => copy.truth(home.at.get(id).rva);
    const stayed = needs.addresses.filter(a => at(a.id) === home.at.get(a.id).rva).length;
    return { copy, other, result, stayed, changed: copy.changed / copy.blocks, ...judge(needs, result, at, id => copy.field(home.fields.get(id).value)) };
}

const line = r => `addresses ${r.found} of ${r.of} (${(100 * r.found / r.of).toFixed(1)}%), WRONG ${r.wrong.length}${r.wrong.length ? ': ' + r.wrong.join(' ') : ''}; fields ${r.fields} of ${r.fieldsOf}, WRONG ${r.fieldsWrong.length}${r.fieldsWrong.length ? ': ' + r.fieldsWrong.join(' ') : ''}`;

export function report(img, needs, build, result, home) {
    const o = [`# Auteur on build ${img.stamp}`, '', `Image ${hex(img.imageSize)}, ${img.functions.length} functions. Looked for with the fingerprints alone; nothing here was run in the game.`, ''];
    const n = { found: 0, ambiguous: 0, missing: 0 };
    for (const { id } of needs.addresses) ++n[result.addresses[id]?.state ?? 'missing'];
    const moved = home ? needs.addresses.filter(({ id }) => build.at.has(id) && home.at.has(id) && build.at.get(id).rva !== home.at.get(id).rva).length : 0;
    o.push(`Addresses: ${n.found} found${home ? ` (${moved} of them somewhere else than in ${home.stamp})` : ''}, ${n.ambiguous} ambiguous, ${n.missing} missing. Fields: ${build.fields.size} of ${needs.fields.length} found.`, '', '## What works and what is off', '', '| Part | | Why |', '|---|---|---|');
    for (const f of needs.features) {
        const l = lacks(f, build);
        const why = l.map(x => x !== 'structures' ? x : f.byHand ? 'it has numbers from the game\'s scripts: check them by hand' : build.layout.get(f.id) === 'moved' ? 'its structures have changed: read them again' : 'too little shows whether its structures are the same');
        o.push(`| ${f.what} (${f.id}) | ${l.length ? 'off' : 'on'} | ${why.join(', ')} |`);
    }
    o.push('', '## Not found', '');
    for (const { id, what } of [...needs.addresses, ...needs.fields]) if (!build.at.has(id) && !build.fields.has(id)) {
        const c = result.addresses[id]?.candidates ?? result.offsets[id]?.candidates;
        o.push(`- ${id} (${what}): ${build.why.get(id)}${c?.length ? '. Candidates: ' + c.map(hex).join(', ') : ''}`);
    }
    o.push('', '## Found', '', '| Name | Address | Before | By |', '|---|---|---|---|');
    for (const { id } of needs.addresses) if (build.at.has(id)) o.push(`| ${id} | ${hex(build.at.get(id).rva)} | ${home?.at.has(id) ? hex(home.at.get(id).rva) : ''} | ${result.addresses[id].how} (${result.addresses[id].by}) |`);
    o.push('', '| Field | Offset | Before | Instructions |', '|---|---|---|---|');
    for (const { id } of needs.fields) if (build.fields.has(id)) o.push(`| ${id} | ${hex(build.fields.get(id).value)} | ${home?.fields.has(id) ? hex(home.fields.get(id).value) : ''} | ${result.offsets[id].by} |`);
    return o.join('\n') + '\n';
}

function main(argv) {
    const flag = n => argv.includes('--' + n), opt = (n, d) => { const i = argv.indexOf('--' + n); return i < 0 ? d : argv[i + 1]; };
    const exe = argv[0];
    if (!exe || exe.startsWith('--')) { console.log(fs.readFileSync(import.meta.filename, 'utf8').split('\n').slice(0, 11).map(l => l.replace(/^\/\/ ?/, '')).join('\n')); return 2; }
    const needs = readNeeds(), img = openImage(exe), own = path.join(FOLDER, `where_${img.stamp}.h`);
    const known = fs.existsSync(own) ? readBuild(own) : null;
    if (flag('learn')) {
        if (!known) { console.log(`There is no file for build ${img.stamp}: nothing to learn from.`); return 1; }
        const prints = learn(img, needs.addresses.map(a => ({ id: a.id, kind: a.kind, rva: known.at.get(a.id).rva })), needs.fields.map(f => ({ id: f.id, value: known.fields.get(f.id).value, from: f.from })));
        fs.writeFileSync(PRINTS, zlib.gzipSync(JSON.stringify({ from: img.stamp, ...prints }), { level: 9 }));
        console.log(`Fingerprints of ${prints.nodes.length} functions written: ${PRINTS}`);
        return 0;
    }
    const prints = readPrints();
    if (flag('check')) {
        if (!known) { console.log(`There is no file for build ${img.stamp} to compare with.`); return 1; }
        const result = find(img, prints), r = judge(needs, result, id => known.at.get(id)?.rva ?? null, id => known.fields.get(id)?.value);
        console.log(`Build ${img.stamp}, its addresses withheld: ${line(r)}`);
        if (r.missed.length) console.log('Not found: ' + r.missed.join(' '));
        if (r.fieldsMissed.length) console.log('Fields not found: ' + r.fieldsMissed.join(' '));
        return r.wrong.length || r.fieldsWrong.length ? 1 : 0;
    }
    if (flag('prove')) {
        let bad = 0;
        for (const level of opt('level', 'moved,light,middle,hard,gone').split(',')) for (const seed of opt('seeds', '1').split(',').map(Number)) {
            const r = prove(img, known, needs, prints, level, seed);
            console.log(`${level} ${seed}: ${Math.round(100 * r.changed)}% of the code changed, ${r.stayed} addresses the same; ${line(r)}${r.missed.length ? '; not found: ' + r.missed.join(' ') : ''}`);
            bad += r.wrong.length + r.fieldsWrong.length;
            if (opt('keep')) fs.writeFileSync(path.join(opt('keep'), `${level}-${seed}.exe`), r.copy.exe);
        }
        return bad ? 1 : 0;
    }
    const out = opt('out', null);
    if (known && !out && !flag('again')) { console.log(`Build ${img.stamp} has a file already (${own}). --check compares, --out <folder> writes elsewhere, --again writes it anew.`); return 1; }
    const result = find(img, prints), build = buildFrom(img, needs, result), folder = out ?? FOLDER;
    const homeFile = path.join(FOLDER, `where_${prints.from}.h`), home = fs.existsSync(homeFile) ? readBuild(homeFile) : null;
    fs.mkdirSync(folder, { recursive: true });
    writeBuild(path.join(folder, `where_${img.stamp}.h`), build, needs, `Build ${img.stamp}, found by tools/data/port-build.mjs with the fingerprints of ${prints.from}. Not run in the game yet.`);
    writeList(folder);
    const text = report(img, needs, build, result, home), reportFile = path.join(out ?? path.join(FOLDER, '../../../../build'), `port-${img.stamp}.md`);
    fs.mkdirSync(path.dirname(reportFile), { recursive: true });
    fs.writeFileSync(reportFile, text);
    // The language wants a table of natives for the build it talks to.
    const nativesFrom = path.join(import.meta.dirname, '../../upstream/vicehook/data', `natives-${prints.from}.json`), nativesTo = path.join(out ?? path.join(import.meta.dirname, '../../mcp/data'), `natives-${img.stamp}.json`);
    let natives = `no table of natives: ${nativesFrom} is not there`;
    if (fs.existsSync(nativesFrom)) {
        const old = JSON.parse(fs.readFileSync(nativesFrom, 'utf8')), made = nativesFor(img, old), n = Object.keys(made.table.natives).length;
        // Hardly any found means the exe keeps them another way: a table of leftovers would only mislead.
        if (n < Object.keys(old.natives).length / 2) natives = `no table of natives: only ${n} of ${Object.keys(old.natives).length} numbers stand in this exe`;
        else if (img.stamp === prints.from && !out) natives = 'the table of natives is ViceHook\'s';
        else { fs.mkdirSync(path.dirname(nativesTo), { recursive: true }); fs.writeFileSync(nativesTo, JSON.stringify(made.table)); natives = `${n} natives in ${nativesTo}${made.gone.length ? `, ${made.gone.length} of the old build are gone` : ''}`; }
    }
    fs.appendFileSync(reportFile, `\n## Natives\n\n${natives}.\n`);
    const off = needs.features.filter(f => lacks(f, build).length);
    console.log(`Build ${img.stamp}: ${build.at.size} of ${needs.addresses.length} addresses and ${build.fields.size} of ${needs.fields.length} fields found. ${needs.features.length - off.length} of ${needs.features.length} parts can be on.`);
    for (const f of off) console.log(`off: ${f.what}: ${lacks(f, build).join(', ')}`);
    console.log(`Natives: ${natives}`);
    console.log(`Report: ${reportFile}`);
    return 0;
}
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) process.exitCode = main(process.argv.slice(2));
