// Blind prompt export, offline MCP discovery and independent evidence review. No live runner.
import fs from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, parseArgs } from 'node:util';
import { fingerprint } from './bench/record.mjs';

const read = path => JSON.parse(fs.readFileSync(path, 'utf8'));
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const text = s => typeof s === 'string' && s.trim().length > 0;
const record = x => x && typeof x === 'object' && !Array.isArray(x);
const distinct = a => new Set(a).size === a.length;
const slug = s => text(s) && /^[a-z][a-z0-9-]{0,63}$/.test(s);
const positive = n => Number.isSafeInteger(n) && n > 0;
const fields = (obj, keys) => record(obj) && isDeepStrictEqual(Object.keys(obj).sort(), keys.split(' ').sort());
function requireThat(condition, reason) { if (!condition) throw Error(reason); }

export function manifest(file) {
  const m = read(file);
  requireThat(fields(m, 'version repeats tasks') && m.version === 1 && positive(m.repeats) && m.repeats <= 10 &&
    Array.isArray(m.tasks) && m.tasks.length && m.tasks.length <= 100, 'Invalid transfer manifest');
  for (const t of m.tasks) {
    requireThat(fields(t, 'id family prompt media criteria') && slug(t.id) && slug(t.family) &&
      text(t.prompt) && t.prompt.length <= 500 && !/[\r\n]/.test(t.prompt) && ['image','clip'].includes(t.media) &&
      Array.isArray(t.criteria) && t.criteria.length >= 2 && t.criteria.every(text) && distinct(t.criteria), 'Invalid task');
  }
  requireThat(distinct(m.tasks.map(t => t.id)) && distinct(m.tasks.map(t => t.prompt.trim().toLowerCase())), 'Duplicate task');
  return m;
}

// No check scripts, candidate commands or tool arguments from the manifest are evaluated.
// Import the stdio client only AFTER replacing any inherited live pipe and local recipe path.
async function discover(m) {
  const name = 'auteur-transfer-' + randomUUID();
  process.env.AUTEUR_PIPE = process.platform === 'win32' ? '\\\\.\\pipe\\' + name : join(tmpdir(), name);
  process.env.AUTEUR_DATA = join(tmpdir(), name + '-absent');
  process.env.AUTEUR_BENCH = '1';
  const { call, close } = await import('./mcp-call.mjs');
  async function ask(tool, args) {
    const r = await call(tool, args);
    const out = r?.content?.find(c => c.type === 'text')?.text;
    requireThat(!r?.isError && text(out) && r?._meta?.requests === 0, 'Offline MCP check failed: ' + tool);
    return out;
  }
  let cases;
  try {
    // Share the worker's single absent-pipe connection attempt across the offline queries.
    cases = await Promise.all(m.tasks.map(async ({ id, prompt }) => {
      const code = `
        const goal = ${JSON.stringify(prompt)};
        const r = await game.routes(goal, {mode:'commands'});
        const p = typeof game.plan === 'function' ? await game.plan(goal) : null;
        return {paths:r.paths.map(({use,verify,undo})=>({use,verify,undo})),gaps:r.gaps,
          commands:r.commands.map(c=>c.name),
          plan:p && {state:p.state,executed:p.executed,steps:p.steps.map(s=>s.use),blockers:p.blockers}};`;
      const [help, out] = await Promise.all([ask('help', { goal: prompt }), ask('run', { code })]);
      const match = /^=> ([\s\S]*)\n\(\d+ ms; 0 request\(s\) to the game carrying 0 native call\(s\)\)$/.exec(out);
      requireThat(match, 'Expected a zero-request run result');
      const routes = JSON.parse(match[1]);
      requireThat(routes.plan === null || routes.plan.executed === false, 'Unexpected plan execution');
      return { id, ...routes, alsoInHelp: routes.commands.filter(c => help.includes(c)) };
    }));
  } finally { close(); }
  return { mode: 'discovery-only', manifest: digest(m), gameRequests: 0, liveTrials: 0,
    noScenePath: cases.filter(c => !c.paths.length).map(c => c.id), cases };
}

export function template(m) {
  return { manifest: digest(m), commit: '', build: '', model: '',
    trials: m.tasks.flatMap(t => Array.from({ length: m.repeats }, (_, i) =>
      ({ task: t.id, take: i + 1, outcome: 'missing' }))) };
}

const empty = x => Array.isArray(x) && x.length === 0;
function idle(s) {
  return fields(s, 'jobs camera tracked') && empty(s.jobs) &&
    isDeepStrictEqual(s.camera, { leaseHeld: false, rendering: false, active: false, ownedCamCount: 0 }) &&
    record(s.tracked) && Object.keys(s.tracked).length > 0;
}
function restored(r) {
  return idle(r.before) && idle(r.after) && isDeepStrictEqual(r.before.tracked, r.after.tracked) &&
    fields(r.cleanup, 'ok remaining errors') && r.cleanup.ok === true && empty(r.cleanup.remaining) && empty(r.cleanup.errors);
}

function checkEvidence(file, t, r) {
  requireThat(fields(r, 'task take source outcome session fresh interventions elapsedMs gameRequests claimed before after cleanup observations media review'),
    'Missing or unexpected trial fields');
  requireThat(r.source === 'game' && r.fresh === true && r.interventions === 0 && text(r.session) && r.session === r.session.trim() &&
    positive(r.elapsedMs) && positive(r.gameRequests) && typeof r.claimed === 'boolean', 'Not an unaided fresh game trial');
  const media = r.media;
  requireThat(fields(media, 'before effect after'), 'Need before, effect and after evidence');
  let last = -1;
  for (const phase of ['before', 'effect', 'after']) {
    const f = media[phase], clip = phase === 'effect' && t.media === 'clip';
    requireThat(fields(f, clip ? 'name sha256 startMs endMs frames' : 'name sha256 startMs') &&
      Number.isFinite(f.startMs) && f.startMs > last && f.startMs >= 0 && text(f.name) &&
      (clip ? positive(f.frames) && f.frames > 1 && Number.isFinite(f.endMs) && f.endMs > f.startMs : /\.(png|jpe?g)$/i.test(f.name)),
      'Wrong type, stale or incomplete ' + phase + ' media');
    requireThat(fingerprint(file, f.name, clip ? 'clip' : 'image-or-clip') === f.sha256, 'Changed ' + phase + ' evidence');
    last = clip ? f.endMs : f.startMs;
  }
  requireThat(Array.isArray(r.observations) && r.observations.length >= 2 &&
    r.observations.every(o => fields(o, 'method source clockMs value') && o.source === 'game' &&
      text(o.method) && Number.isFinite(o.clockMs) &&
      o.clockMs > media.before.startMs && o.clockMs < media.after.startMs && record(o.value) && Object.keys(o.value).length > 0 &&
      o.value.ok !== false && !o.value.error && !o.value.errors?.length) &&
    new Set(r.observations.map(o => o.method.trim())).size >= 2, 'Need readbacks from two different methods within the take');
}

// Hash the raw trial plus its cohort, not a row number. Changes require a fresh review.
// A file signature and a clock do NOT establish what the scene looked like or who ran it.
export function audit(m, file) {
  const packet = read(file);
  const { manifest, commit, build, model, trials } = packet;
  requireThat(fields(packet, 'manifest commit build model trials') && manifest === digest(m) &&
    text(commit) && /^[a-f0-9]{40}$/.test(commit) && text(build) && text(model) && Array.isArray(trials), 'Invalid cohort or manifest mismatch');
  const key = r => r.task + ':' + r.take;
  const slots = new Map(template(m).trials.map(r => [key(r), r]));
  const seen = new Set(), identities = new Map();
  for (const r of trials) {
    requireThat(record(r) && slug(r.task) && positive(r.take) && slots.has(key(r)) && !seen.has(key(r)), 'Duplicate or unknown trial');
    seen.add(key(r)); slots.set(key(r), r);
    // Count both sides of any collision, including reuse of a failed take.
    for (const id of [r.session, ...Object.values(r.media ?? {}).map(f => f?.sha256)].filter(text))
      identities.set(id, (identities.get(id) || 0) + 1);
  }
  const rows = [...slots.values()].map(r => {
    const t = m.tasks.find(t => t.id === r.task);
    const row = { task: r.task, family: t.family, take: r.take };
    if (r.outcome === 'missing' && fields(r, 'task take outcome')) return { ...row, state: 'missing' };
    if (!restored(r) || r.review?.restored === false) return { ...row, state: 'cleanup-unconfirmed' };
    if (r.outcome !== 'completed') return { ...row, state: 'failed-run' };
    const { review, ...raw } = r;
    try {
      checkEvidence(file, t, r);
      requireThat([r.session, ...Object.values(r.media).map(f => f.sha256)].every(id => identities.get(id) === 1),
        'Repeated session or media');
      row.digest = digest({ manifest, commit, build, model, raw });
      if (review === null) return { ...row, state: 'pending-review' };
      requireThat(fields(review, 'digest reviewer criteria restored restorationNote') && review.digest === row.digest && text(review.reviewer) &&
        !identities.has(review.reviewer.trim()) && typeof review.restored === 'boolean' &&
        text(review.restorationNote) && Array.isArray(review.criteria) && review.criteria.length === t.criteria.length &&
        review.criteria.every((c, i) => fields(c, 'criterion verdict note observation') && c.criterion === t.criteria[i] &&
          Number.isInteger(c.observation) && r.observations[c.observation] &&
          ['pass', 'partial', 'fail'].includes(c.verdict) && text(c.note)), 'Need a separate, matching review of every criterion');
      const pass = review.criteria.every(c => c.verdict === 'pass');
      return { ...row, state: pass ? 'reviewed-pass' : 'reviewed-miss', falseClaim: !pass && r.claimed,
        elapsedMs: r.elapsedMs, gameRequests: r.gameRequests };
    } catch (e) { return { ...row, state: 'inconclusive', reason: e.message }; }
  });
  const count = state => rows.filter(r => r.state === state).length;
  const families = [...new Set(m.tasks.map(t => t.family))].map(family => {
    const group = rows.filter(r => r.family === family);
    return { family, planned: group.length, reviewedPasses: group.filter(r => r.state === 'reviewed-pass').length };
  });
  return { manifest, commit, build, model, families, planned: rows.length, reviewedPasses: count('reviewed-pass'),
    falseClaims: rows.filter(r => r.falseClaim).length, stopForCleanup: count('cleanup-unconfirmed') > 0, rows };
}

async function main() {
  const string = { type: 'string' }, flag = { type: 'boolean' };
  const { values: opt } = parseArgs({ options: { manifest: string, prompt: string, dry: flag, template: flag, audit: string } });
  requireThat([opt.prompt, opt.dry, opt.template, opt.audit].filter(Boolean).length === 1,
    'Choose --dry | --prompt <id> | --template | --audit <packet.json> [--manifest <tasks.json>]');
  const m = manifest(opt.manifest ?? new URL('transfer-cases.json', import.meta.url));
  if (opt.prompt) {
    const t = m.tasks.find(t => t.id === opt.prompt);
    requireThat(t, 'Unknown task');
    return console.log(t.prompt);
  }
  const result = opt.dry ? await discover(m) : opt.template ? template(m) : audit(m, opt.audit);
  console.log(JSON.stringify(result, null, 2));
  if (opt.audit && result.reviewedPasses !== result.planned) process.exitCode = result.stopForCleanup ? 1 : 3;
}

if (import.meta.main ?? process.argv[1] === fileURLToPath(import.meta.url))
  main().catch(e => { console.error(e.message); process.exitCode = 1; });
