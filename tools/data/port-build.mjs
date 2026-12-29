// Finds everything Auteur needs in another build of the game, and writes the file the addon chooses by the exe's own
// timestamp. docs/new-build.md has the whole procedure.
//
//   node tools/data/port-build.mjs <the game's exe>                 finds; writes where_<timestamp>.h, all.h, the table of natives and a report
//   node tools/data/port-build.mjs <exe> --out <folder>             the same into a folder, the addon is left alone
//   node tools/data/port-build.mjs <exe> --check                    finds in a build that has a file, and compares. Writes nothing
//   node tools/data/port-build.mjs <exe> --prove [--seeds 1,2] [--level middle] [--jobs 4]   the same on altered copies (in memory), so many side by side
//   node tools/data/port-build.mjs <exe> --learn                    makes the fingerprints again from a build that has a file
//   node tools/data/port-build.mjs <exe> --runtime <file> [--natives <file>]   for an addon that is not built again: game.adapt() runs this
//        --prints <file>   other fingerprints than tools/port/fingerprints.json.gz, also with --learn
//        --memory <base>   the exe is a copy of the image as it stood in memory at that address
//        --known <file>    with --learn: a build that is known from such a run-time file
//
// The finding itself sees the fingerprints and the exe, never an address of another build.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn } from 'node:child_process';
import { openImage } from '../port/image.mjs';
import { learn, find } from '../port/match.mjs';
import { scramble, random } from '../port/scramble.mjs';
import { FOLDER, PRINTS, readNeeds, readBuild, buildFrom, writeBuild, writeList, lacks, nativesFor, meanings, runtimeText } from '../port/builds.mjs';

export const LEVELS = {
    moved: {},
    still: { edited: 0.15, depth: 0.04 },   // code changed, structures not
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
    // A hook whose register holds something else now is worse than one that is missing.
    const judged = judge(needs, result, at, id => copy.field(home.fields.get(id).value));
    for (const h of needs.hooks) if (result.addresses[h.id]?.state === 'found' && h.registers.some(r => r === 'rsi' || r === 'rdi') && copy.swapped(home.at.get(h.id).rva)) judged.wrong.push(h.id + ' (its register)');
    // Whether a part's structures are the same: said although one of the offsets its functions use has moved, not said although none has.
    const uses = new Map();
    for (const n of prints.nodes) for (const [, disp, id] of n.reads) uses.set(id, (uses.get(id) ?? new Set()).add(disp));
    const shapes = { same: 0, still: 0, wrong: [], unsaid: [] }, build = buildFrom(other, needs, result);
    for (const f of needs.features) if (!f.whole && !f.byHand) {
        const moved = f.needs.some(id => [...uses.get(id) ?? []].some(d => copy.field(d) !== d)), says = build.layout.get(f.id);
        if (!moved) ++shapes.still;
        if (says === 'same') { if (moved) shapes.wrong.push(f.id); else ++shapes.same; } else if (!moved) shapes.unsaid.push(`${f.id} (${says})`);
    }
    const on = needs.features.filter(f => !lacks(f, build).length).length;
    return { copy, other, result, shapes, on, stayed, changed: copy.changed / copy.blocks, ...judged };
}

const line = r => `addresses ${r.found} of ${r.of} (${(100 * r.found / r.of).toFixed(1)}%), WRONG ${r.wrong.length}${r.wrong.length ? ': ' + r.wrong.join(' ') : ''}; fields ${r.fields} of ${r.fieldsOf}, WRONG ${r.fieldsWrong.length}${r.fieldsWrong.length ? ': ' + r.fieldsWrong.join(' ') : ''}${r.shapes ? `; structures the same in ${r.shapes.still} parts, said of ${r.shapes.same}, WRONG ${r.shapes.wrong.length}${r.shapes.wrong.length ? ': ' + r.shapes.wrong.join(' ') : ''}${r.shapes.unsaid.length ? ', not said: ' + r.shapes.unsaid.join(', ') : ''}; ${r.on} parts on` : ''}`;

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

// Each copy in a process of its own, so many at a time, and the sum of them all.
async function proveBeside(exe, all, jobs, keep) {
    let bad = 0, found = 0, of = 0, fields = 0, fieldsOf = 0, still = 0, same = 0;
    const missed = new Map(), left = [...all];
    await Promise.all(Array.from({ length: Math.min(jobs, all.length) }, async () => {
        for (let one; (one = left.shift());) {
            const text = await new Promise(done => {
                let t = '';
                const child = spawn(process.execPath, [import.meta.filename, exe, '--prove', '--level', one[0], '--seeds', String(one[1]), ...(keep ? ['--keep', keep] : [])], { windowsHide: true });
                for (const s of [child.stdout, child.stderr]) { s.setEncoding('utf8'); s.on('data', x => { t += x; }); }
                child.on('close', () => done(t)); child.on('error', e => done(String(e)));
            });
            process.stdout.write(text);
            const m = /addresses (\d+) of (\d+) .*?WRONG (\d+).*?; fields (\d+) of (\d+), WRONG (\d+).*?the same in (\d+) parts, said of (\d+), WRONG (\d+)/.exec(text);
            if (!m) { ++bad; console.log(`${one.join(' ')}: did not come to its end`); continue; }
            found += Number(m[1]); of += Number(m[2]); fields += Number(m[4]); fieldsOf += Number(m[5]); bad += Number(m[3]) + Number(m[6]) + Number(m[9]); still += Number(m[7]); same += Number(m[8]);
            for (const id of (/; not found: ([\w ]+)/.exec(text)?.[1] ?? '').split(' ')) if (id) missed.set(id, (missed.get(id) ?? 0) + 1);
        }
    }));
    console.log(`All ${all.length} copies: addresses ${found} of ${of} (${(100 * found / of).toFixed(1)}%), fields ${fields} of ${fieldsOf}, structures said to be the same ${same} of ${still}, wrong or not ended ${bad}`);
    if (missed.size) console.log('Most often not found: ' + [...missed].sort((a, b) => b[1] - a[1]).slice(0, 30).map(([id, n]) => `${id} ${n}`).join(', '));
    return bad ? 1 : 0;
}

// A file is there whole or not at all: somebody may read it at this moment.
function whole(file, content) { fs.writeFileSync(file + '.new', content); fs.renameSync(file + '.new', file); }

// For an addon that is not built again (mcp/adapt.mjs): the description it reads beside ViceHook.dll, and the natives' table.
function writeRuntime(img, needs, prints, file, nativesTo) {
    const now = meanings(needs), result = find(img, prints), other = id => prints.means && prints.means[id] !== now[id];
    for (const id of Object.keys(result.addresses)) if (other(id)) result.addresses[id] = { state: 'missing', why: 'the fingerprints are of an older list of Auteur\'s' };
    for (const id of Object.keys(result.offsets)) if (other(id)) result.offsets[id] = { state: 'missing', why: 'the fingerprints are of an older list of Auteur\'s' };
    const build = buildFrom(img, needs, result), live = needs.fields.filter(f => f.from.includes('live') && !build.fields.has(f.id)).map(f => f.id);
    let natives = null;
    if (nativesTo) {
        const old = path.join(import.meta.dirname, '../../upstream/vicehook/data', `natives-${prints.from}.json`), before = fs.existsSync(old) ? old : path.join(path.dirname(nativesTo), path.basename(old));
        if (fs.existsSync(before)) {
            const table = JSON.parse(fs.readFileSync(before, 'utf8')), made = nativesFor(img, table), n = Object.keys(made.table.natives).length;
            natives = { found: n, of: Object.keys(table.natives).length };
            if (n >= natives.of / 2) { fs.mkdirSync(path.dirname(nativesTo), { recursive: true }); whole(nativesTo, JSON.stringify(made.table)); } else natives.why = 'too few for a table';
        } else natives = { found: 0, why: `the table of build ${prints.from} is not here` };
    }
    whole(file, runtimeText(build, needs, `Build ${img.stamp}, found by the porting tool with the fingerprints of ${prints.from}.`));
    console.log(`RESULT ${JSON.stringify({ build: img.stamp, from: prints.from, addresses: `${build.at.size} of ${needs.addresses.length}`, fields: `${build.fields.size} of ${needs.fields.length}`, live, natives, missing: Object.fromEntries(needs.addresses.filter(a => !build.at.has(a.id)).map(a => [a.id, build.why.get(a.id)])) })}`);
    return 0;
}
// name=number,...: offsets that were read off the running game, added to such a file.
function addFields(file, needs, list) {
    const build = readBuild(file);
    for (const one of list.split(',')) {
        const [id, v] = one.split('='), value = Number(v);
        if (!needs.fields.some(f => f.id === id) || !Number.isInteger(value) || value < 0 || value > 0x100000) { console.log(`${one} is no field and its offset`); return 1; }
        build.fields.set(id, { value, state: 'live' });
    }
    whole(file, runtimeText(build, needs, /^\/\/ (.*)$/m.exec(fs.readFileSync(file, 'utf8'))?.[1] ?? 'found by the porting tool'));
    console.log('RESULT {}');
    return 0;
}

function main(argv) {
    const flag = n => argv.includes('--' + n), opt = (n, d) => { const i = argv.indexOf('--' + n); return i < 0 ? d : argv[i + 1]; };
    const exe = argv[0];
    if (!exe || exe.startsWith('--')) { console.log(fs.readFileSync(import.meta.filename, 'utf8').split('\n').slice(0, 15).map(l => l.replace(/^\/\/ ?/, '')).join('\n')); return 2; }
    const needs = readNeeds();
    if (flag('add')) return addFields(exe, needs, opt('add'));
    const img = openImage(exe, { memory: opt('memory', null) }), own = path.join(FOLDER, `where_${img.stamp}.h`);
    const known = opt('known') ? readBuild(opt('known')) : fs.existsSync(own) ? readBuild(own) : null, printsFile = opt('prints', PRINTS);
    if (flag('learn')) {
        if (!known) { console.log(`There is no file for build ${img.stamp}: nothing to learn from.`); return 1; }
        const prints = learn(img, needs.addresses.filter(a => known.at.has(a.id)).map(a => ({ id: a.id, kind: a.kind, rva: known.at.get(a.id).rva })), needs.fields.filter(f => known.fields.has(f.id)).map(f => ({ id: f.id, value: known.fields.get(f.id).value, from: f.from })), needs.hooks.filter(h => known.at.has(h.id)),
            needs.features.filter(f => !f.whole && !f.needs.some(id => needs.addresses.find(a => a.id === id).kind !== 'data')).flatMap(f => f.needs));
        whole(printsFile, zlib.gzipSync(JSON.stringify({ from: img.stamp, means: meanings(needs), ...prints }), { level: 9 }));
        console.log(`Fingerprints of ${prints.nodes.length} functions written: ${printsFile}\nRESULT ${JSON.stringify({ functions: prints.nodes.length })}`);
        return 0;
    }
    const prints = readPrints(printsFile);
    if (flag('runtime')) return writeRuntime(img, needs, prints, opt('runtime'), opt('natives', null));
    if (flag('check')) {
        if (!known) { console.log(`There is no file for build ${img.stamp} to compare with.`); return 1; }
        const result = find(img, prints), r = judge(needs, result, id => known.at.get(id)?.rva ?? null, id => known.fields.get(id)?.value);
        console.log(`Build ${img.stamp}, its addresses withheld: ${line(r)}`);
        if (r.missed.length) console.log('Not found: ' + r.missed.join(' '));
        if (r.fieldsMissed.length) console.log('Fields not found: ' + r.fieldsMissed.join(' '));
        return r.wrong.length || r.fieldsWrong.length ? 1 : 0;
    }
    if (flag('prove')) {
        const all = opt('level', 'moved,still,light,middle,hard,gone').split(',').flatMap(level => opt('seeds', '1').split(',').map(seed => [level, Number(seed)])), jobs = Number(opt('jobs', 1));
        if (jobs > 1 && all.length > 1) return proveBeside(exe, all, jobs, opt('keep'));
        let bad = 0;
        for (const [level, seed] of all) {
            const r = prove(img, known, needs, prints, level, seed);
            console.log(`${level} ${seed}: ${Math.round(100 * r.changed)}% of the code changed, ${r.stayed} addresses the same; ${line(r)}${r.missed.length ? '; not found: ' + r.missed.join(' ') : ''}${r.fieldsMissed.length ? '; fields not found: ' + r.fieldsMissed.join(' ') : ''}`);
            bad += r.wrong.length + r.fieldsWrong.length + r.shapes.wrong.length;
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
if (process.argv[1] && path.resolve(process.argv[1]) === import.meta.filename) process.exitCode = await main(process.argv.slice(2));
