// One closed-loop rehearsal through real MCP stdio. No live target, sync, capture or save writes.
// The Windows mode builds a private slot. The portable mode starts only the MCP server.
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { parseArgs } from 'node:util';
import { candidate, checkSdk } from '../preflight.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const version = 'auteur-creative-sim/1';
const usage = `node tools/bench/creative-sim.mjs --fixture
node tools/bench/creative-sim.mjs --windows --expect FULL_SHA [--sdk-from LOCAL_VICEHOOK_REPO]
--fixture: replay supplied data through MCP; no native simulator required.
--windows: clean checkout, pinned SDK, Windows build tools. Builds and runs an isolated
simulator. Reads only. No game install, real game, capture or visual verification.
See docs/creative-sim.md for what each checkpoint proves.`;

// These functions are run scripts, not imports of language internals. Keep the two
// calls separate: replay must work across the JSON boundary without a take token.
async function collect(instance) {
  const confirm = async () => {
    const status = await game.status();
    if (!instance || status.simulator !== true || status.protocol !== 4 ||
        status.build !== 1 || status.instance !== instance) throw Error('Wrong simulator instance, build or protocol');
  };
  await confirm();
  const options = { radius:120, limit:3 };
  const survey = await world.survey(options);
  if (survey.source.runtime !== 'simulator' || survey.source.build !== 1)
    throw Error('world.survey: not a simulator sample');

  const floor = await scout.scan(survey.me.pos, { side:3, from:[0,1], to:[2,1], ignore:me });
  const { coverage, route, heights, origin, stepM } = floor;
  if (floor.source !== 'addon-samples' || coverage.columnsProbed !== 9 || coverage.usable !== 9 ||
      route.state !== 'sampled' || route.points.length < 3 || coverage.rays < 9 * (route.points.length - 1))
    throw Error('scout.scan: incomplete floor or path ' + JSON.stringify({coverage,route}));

  const cast = { lead:me };
  const copy = await blocking.copy(cast, { anchor:'lead' });
  if (!copy.ok) throw Error('blocking.copy: ' + copy.problems.join(', '));
  const original = await blocking.check(copy.spec, cast);
  const displaced = [...copy.spec.origin];
  displaced[0] += 2; // move only the plan, not the player
  const miss = await blocking.check({ ...copy.spec, origin:displaced }, cast);
  if (!original.ok || original.state !== 'verified' || original.roles.lead.handle !== survey.me.handle ||
      original.visualConfirmed !== null || !original.roles.lead.pos.every((v,i) => Math.abs(v-survey.me.pos[i]) < 0.01) ||
      miss.ok !== false || miss.state !== 'partial' ||
      !(Math.abs(miss.roles.lead.posErrorM - 2) < 0.01))
    throw Error('blocking.check: failed on/off-mark control ' + JSON.stringify({original,miss}));

  const take = await continuity.watch(cast, { samples:3, everyMs:100, maxGapMs:1500 });
  if (take.source !== 'simulator' || take.state !== 'sampled' || take.sampled !== 3 || take.gaps.length)
    throw Error('continuity.watch: ' + JSON.stringify(take));
  const still = continuity.analyse(take, { always:[{ role:'lead', metric:'travelM', max:0.01 }] });
  const walk = continuity.analyse(take, { sequence:[{ role:'lead', metric:'travelM', min:1 }] });
  if (still.state !== 'observed' || walk.state !== 'not_observed' || still.semanticVerdict !== null)
    throw Error('continuity.analyse: expected a stationary subject, not a walk');
  const after = await world.survey(options);
  const delta = world.changes(survey, after);
  const lead = survey.me.handle;
  if (!survey.me.model || survey.me.model !== after.me.model || delta.playerChanged || !delta.compared ||
      delta.ambiguous.includes(lead) || delta.changed.some(c => c.handle === lead))
    throw Error('world.changes: player changed or could not be compared');
  await confirm();
  return {
    sample:{ survey, heights, origin, stepM, frames:continuity.frames(take) },
    reads:{ compared:delta.compared, completeSurvey:survey.coverage.complete, columns:coverage.columnsProbed,
      rays:coverage.rays, edges:route.points.length-1, mark:original.state, offsetErrorM:miss.roles.lead.posErrorM,
      samples:take.sampled, still:still.state, walk:walk.state },
  };
}

function replay({ survey, heights, origin, stepM, frames }) {
  const actors = world.select(survey, { kind:'ped' });
  const cars = world.select(survey, { kind:'vehicle' });
  if (!actors.sampleOnly || !actors.matches.length || !cars.matches.length)
    throw Error('world.select: expected a ped and vehicle in the seeded sample');

  // Reserve the lead's mark. What happens to a route and a proposed extra
  // if that centre floor cell becomes unavailable? Don't move either actor.
  const path = { origin, stepM, from:[0,1], to:[2,1] };
  const baseline = scout.plan(heights, path);
  const reserved = heights.map(row => row.slice());
  reserved[1][1] = null;
  const detour = scout.plan(reserved, path);
  if (baseline.source !== 'supplied' || baseline.route.state !== 'inferred' || baseline.route.points.length !== 3 ||
      detour.route.state !== 'inferred' || detour.route.points.length !== 5 || detour.coverage.rays !== 0)
    throw Error('scout.plan: supplied grid should detour around the reserved mark');

  const lead = survey.me.pos;
  const shifts = detour.route.points.map(p => [p[0]-lead[0],p[1]-lead[1],0]);
  const spec = { origin:lead, marks:{ extra:{ offset:[0,0,0] } }, clearanceM:0.1,
    keepOut:[{ pos:lead, radiusM:0.35 }] };
  const fit = blocking.fit(spec, { shifts:[[0,0,0], ...shifts] });
  if (blocking.plan(spec).state !== 'blocked' || !fit.ok || fit.plan.visualConfirmed !== null ||
      !(Math.abs(fit.travelM - stepM) < 0.01) || !blocking.plan(fit.spec).ok)
    throw Error('blocking.fit: no valid adjacent origin outside the lead mark');
  const still = continuity.analyse(frames, { always:[{ role:'lead', metric:'distanceM', relativeTo:lead, max:0.01 }],
    maxGapMs:1500 });
  if (still.source !== 'provided' || still.state !== 'observed' || still.sampled !== 3 || still.semanticVerdict !== null)
    throw Error('continuity.analyse: supplied frames do not confirm the original mark');
  return { peds:actors.matches.length, vehicles:cars.matches.length, route:detour.route.state,
    detourEdges:detour.route.points.length-1, extraShiftM:fit.travelM, frameSource:still.source, mark:still.state };
}

export function fixture() {
  const lead = [10,20,2];
  return { survey:{ schema:'auteur.survey/1', source:{runtime:'unknown'},
      me:{kind:'ped',handle:'0x1:0xA',model:null,pos:lead},
      nearby:[{kind:'ped',handle:'0x2:0xA',model:null,pos:[14,21,2]},
        {kind:'vehicle',handle:'0x3:0xB',model:null,pos:[6,19,2]}] },
    heights:[[1,1,1],[1,1,1],[1,1,1]], origin:[9,19], stepM:1,
    frames:[0,100,200].map(t => ({startMs:t,endMs:t+5,poses:{lead:{pos:lead,rotDeg:[0,0,0]}}})) };
}

export const collectCode = instance => 'return await (' + collect + ')(' + JSON.stringify(instance) + ')';
export const replayCode = sample => 'return (' + replay + ')(' + JSON.stringify(sample) + ')';

export async function rehearse(call, instance) {
  const requests = [];
  async function run(code) {
    const result = await call('run', { code, timeout_s:60 });
    const text = result?.content?.find(c => c.type === 'text')?.text;
    if (!text || result.isError || result.content.length !== 1) throw Error(text || 'No MCP result');
    const count = result._meta?.requests;
    if (!Number.isSafeInteger(count) || count < 0 || (instance === undefined && count !== 0))
      throw Error('Missing or unexpected MCP request count');
    requests.push(count);
    // compact() prints longer JSON with nested braces on separate, indented lines.
    const match = /^=> (\{[^\n]*\}|\{\n[\s\S]*?^\})$/m.exec(text);
    if (!match) throw Error('No complete JSON value in MCP run result');
    return JSON.parse(match[1]);
  }
  if (instance !== undefined && !instance) throw Error('Missing simulator instance');
  const {sample,reads} = instance === undefined ? {sample:fixture()} : await run(collectCode(instance));
  if (instance !== undefined && (!requests[0] || sample?.survey?.source?.runtime !== 'simulator' ||
      reads?.mark !== 'verified' || reads.columns !== 9 || !(reads.rays >= 18) ||
      reads.samples !== 3 || reads.still !== 'observed' || reads.walk !== 'not_observed'))
    throw Error('No simulator reads or incomplete receipt');
  const result = await run(replayCode(sample));
  if (result?.route !== 'inferred' || result.frameSource !== 'provided' || result.mark !== 'observed')
    throw Error('Missing replay evidence');
  return {version, source:reads ? 'simulator' : 'fixture', requests, reads, replay:result, visualConfirmed:null};
}

async function stdio(instance) {
  let client, timer;
  // Bound startup too: mcp-call keeps a pending promise if a child exits before replying.
  const deadline = new Promise((_,reject) => {
    timer = setTimeout(() => reject(Error('MCP rehearsal timed out')), 150000);
  });
  try {
    client = await Promise.race([import('../mcp-call.mjs'), deadline]);
    return await Promise.race([rehearse(client.call, instance), deadline]);
  } finally { clearTimeout(timer); client?.close(); }
}

async function windows(opt) {
  const lock = join(tmpdir(), 'auteur-preflight.lock');
  // Share the preflight lock for the *whole* async session, including teardown.
  // preflight.exclusive is synchronous and would release it on the first await.
  const fd = fs.openSync(lock, 'wx');
  try {
    fs.writeFileSync(fd, JSON.stringify({pid:process.pid, started:new Date().toISOString()}));
    const sha = candidate(root, opt.expect);
    const sdk = checkSdk(root, opt['sdk-from']);
    process.env.AUTEUR_NATIVES = join(root, 'upstream/vicehook/data/natives-1794606036.json');
    const step = (bin, ...args) => execFileSync(bin, args, {cwd:root, stdio:'inherit'});
    step('cmd.exe', '/d', '/c', 'addon\\build.bat');
    step(process.execPath, 'tools/check/verify-build.mjs');
    step('cmd.exe', '/d', '/c', 'tools\\sim\\build.bat');
    const sim = await (await import('../sim/session.mjs')).startSim();
    let report;
    try {
      const hello = sim.bridge.hello;
      if (!hello?.instance || hello.simulator !== true || hello.protocol !== 4 || hello.game_build !== 1)
        throw Error('Expected the normal protocol-4 simulator');
      report = await stdio(hello.instance);
    } finally { await sim.stop(); }
    candidate(root, sha);
    return {...report, sha, sdk};
  } finally { fs.closeSync(fd); fs.unlinkSync(lock); }
}

async function main(args) {
  const {values:opt} = parseArgs({args, options:{
    fixture:{type:'boolean'}, windows:{type:'boolean'}, expect:{type:'string'}, 'sdk-from':{type:'string'},
    version:{type:'boolean'}, help:{type:'boolean'},
  }});
  if (opt.help) return console.log(usage);
  if (opt.version) return console.log(version);
  if (!!opt.fixture === !!opt.windows || (opt.fixture && (opt.expect !== undefined || opt['sdk-from'] !== undefined)))
    throw Error('Choose exactly one mode. ' + usage);
  if (opt['sdk-from'] === '') throw Error('Provide a local ViceHook repository');
  if (opt.windows && (process.platform !== 'win32' || !/^[\da-f]{40}$/.test(opt.expect)))
    throw Error('--windows requires Windows and --expect FULL_SHA');
  for (const k of Object.keys(process.env)) if (/^(AUTEUR_|VICEHOOK_SDK$|NODE_TEST_CONTEXT$)/i.test(k)) delete process.env[k];
  const slot = 'creative-' + randomUUID().slice(0,12);
  process.env.AUTEUR_SLOT = slot;
  process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\auteur-' + slot : join(tmpdir(), 'auteur-' + slot);
  process.env.AUTEUR_DATA = join(tmpdir(), 'auteur-' + slot + '-absent');
  process.env.AUTEUR_BENCH = '1';
  console.log(JSON.stringify(opt.fixture ? await stdio() : await windows(opt)));
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await main(process.argv.slice(2)); }
  catch (e) { console.error('Creative rehearsal stopped:', e.message); process.exitCode = 1; }
}
