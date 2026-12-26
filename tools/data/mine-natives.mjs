// Mine the game's decompiled scripts (and every other native source on this machine) into
// mcp/knowledge/data/native-meta-<build>.json: parameter names, units, common values, call sites and struct layouts.
//
//   node tools/data/mine-natives.mjs                 mine and write the file, print the coverage
//   node tools/data/mine-natives.mjs --check         mine, write, then assert known facts (and that a rerun is identical)
//   node tools/data/mine-natives.mjs --limit 40      only the first 40 scripts (a quick look; the file is not written)
//   node tools/data/mine-natives.mjs --show NAME     print what the written file says of one native or struct type
//   --build <n>, --dir <scripts folder>         another build or folder
import { mineNativeMeta, writeNativeMeta, loadNativeMeta, nativeMeta, structMeta, metaFile } from '../../mcp/knowledge/native_meta.mjs';
import { findNativeCallers } from '../../mcp/knowledge/scripts_index.mjs';

const argv = process.argv.slice(2);
const opt = name => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
const has = name => argv.includes(name);
const build = opt('--build') || '1794606036';
const dir = opt('--dir');
const limit = opt('--limit') ? Number(opt('--limit')) : undefined;
const log = m => process.stderr.write(m + '\n');

if (has('--show')) {
  const name = opt('--show');
  const hit = /^type_/.test(name) ? structMeta(name, { build }) : nativeMeta(name, { build });
  console.log(hit ? JSON.stringify(hit, null, 1) : `nothing known of ${name} in ${metaFile(build)}`);
  process.exit(hit ? 0 : 1);
}

const meta = await mineNativeMeta({ build, dir, limit, log });
const c = meta.coverage;
if (!limit) log(`wrote ${writeNativeMeta(meta)}`);
console.log(`scripts ${c.scripts}, native call sites ${c.scriptCalls}, ${c.seconds} s
natives in the database ${c.natives}; written ${Object.keys(meta.natives).length}
  with call sites ${c.withCalls} (${c.callSites} calls)
  with at least one parameter name ${c.withNames}; parameters named ${c.paramsNamed} of ${c.paramsTotal}
  with a unit (beyond a typed bool) ${c.nativesWithUnit}; parameters with one ${c.paramsWithUnit}; by unit ${JSON.stringify(c.unitsByKind)}
  with a pointer parameter ${c.nativesWithPointer} (${c.pointerParams} parameters)
  structs passed to natives ${c.structs}: ${c.structFields} fields, ${c.structFieldsTyped} typed
  name sources (parameters): ${JSON.stringify(c.nameSources)}
struct offsets: ${meta.structOffsets.unit}
most-called natives with no parameter names:
  ${c.mostCalledWithoutNames.join('\n  ')}`);

if (has('--check')) {
  const fails = [];
  const ok = (cond, what) => { console.log(`${cond ? 'ok  ' : 'FAIL'} ${what}`); if (!cond) fails.push(what); };
  const loaded = loadNativeMeta({ build });
  ok(loaded && Object.keys(loaded.natives).length === Object.keys(meta.natives).length, 'the written file loads back with every native');
  const heading = nativeMeta('SET_ENTITY_HEADING', { build });
  ok(heading && heading.params[1] && heading.params[1].unit === 'rad', `SET_ENTITY_HEADING's angle is radians (${heading && heading.params[1].unitWhy})`);
  ok(heading && heading.params[1].unitWhy && !/^hand-written/.test(heading.params[1].unitWhy), 'that radian rests on the scripts, not only the hand table');
  const cam = nativeMeta('CAMERA.SET_CAM_COORD', { build });
  ok(cam && cam.params.length === 3 && cam.params[2].unit === 'bool', 'SET_CAM_COORD has three parameters, a boolean last');
  ok(cam && cam.examples.length >= 1 && /SET_CAM_COORD\(/.test(cam.examples[0]) && /\.cs:\d+$/.test(cam.examples[0]), 'SET_CAM_COORD has a real example with script and line');
  const callers = await findNativeCallers('SET_CAM_COORD', { limit: 1 });
  ok(cam && callers.indexed && cam.calls === callers.calls, `SET_CAM_COORD's call count matches the script index (${cam && cam.calls} vs ${callers.calls})`);
  const speech = structMeta('type_9F66AC747A40A5DB', { build });
  ok(speech && speech.fields['0x10'] && speech.fields['0x10'].type === 'hash', `the speech struct's field 0x10 is a hash (${speech && speech.fields['0x10'] && speech.fields['0x10'].note})`);
  ok(speech && speech.fields['0x2C'] && speech.fields['0x2C'].type === 'entity', 'the speech struct\'s field 0x2C is an entity (the ped spoken to)');
  const play = nativeMeta('PLAY_PED_AMBIENT_SPEECH_NATIVE', { build });
  ok(play && play.params[1].pointer && play.params[1].struct === 'type_9F66AC747A40A5DB', 'PLAY_PED_AMBIENT_SPEECH_NATIVE takes the speech struct by pointer');
  ok(speech && speech.passedTo.includes('PLAY_PED_AMBIENT_SPEECH_NATIVE'), 'the speech struct lists PLAY_PED_AMBIENT_SPEECH_NATIVE among the natives it is passed to');
  ok(meta.structOffsets.unit === 'bytes', 'struct offsets are bytes');
  const getHeading = nativeMeta('GET_ENTITY_HEADING', { build });
  ok(getHeading && getHeading.ret.unit === 'rad', 'GET_ENTITY_HEADING returns radians');
  const tag = nativeMeta('_TAG_GET_TRANSFORM', { build });
  ok(tag && /^_0x/.test(tag.name) && tag.alias === '_TAG_GET_TRANSFORM' && tag.params.some(p => p.pointer), 'an unnamed native is found by its alias and keeps its _0x key, with pointer parameters');
  // Determinism: the same scripts twice give the same table.
  const a = await mineNativeMeta({ build, dir, limit: 25 });
  const b = await mineNativeMeta({ build, dir, limit: 25 });
  const strip = m => JSON.stringify({ ...m, generated: 0, coverage: { ...m.coverage, seconds: 0 } });
  ok(strip(a) === strip(b), 'two runs over the same scripts write the same table');
  console.log(fails.length ? `${fails.length} check(s) failed` : 'all checks passed');
  process.exit(fails.length ? 1 : 0);
}
