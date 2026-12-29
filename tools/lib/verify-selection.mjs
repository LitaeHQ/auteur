// The normal verifier accumulates historical coverage. Focused runs instead report
// one invocation; no prior credits can satisfy, or be updated by, this path.
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

export function verifyOptions(args) {
  const options = { sim: { type: 'boolean' }, all: { type: 'boolean' },
    only: { type: 'string' }, one: { type: 'string' }, expect: { type: 'string' }, part: { type: 'string' } };
  const { values, tokens } = parseArgs({ args, options, tokens: true });
  const seen = new Set();
  for (const token of tokens) {
    if (token.kind !== 'option' || seen.has(token.name)) throw Error('Unexpected or repeated verify option: ' + token.rawName);
    seen.add(token.name);
  }
  const only = values.only?.split(',') ?? null;
  // Do not trim: dropping caller-supplied spaces could broaden a substring search.
  if (only?.some(s => !s.trim() || s.trimStart().startsWith('-')))
    throw Error('--only needs nonempty check name fragments; no empty items or switches');
  const { one, expect, sim = false, all = false } = values;
  if (one !== undefined) {
    if (one !== (sim ? 'sim' : 'game')) throw Error('Use --one game or --sim --one sim');
    if (only?.length !== 1 || !/^[0-9a-f]{40}$/.test(expect ?? ''))
      throw Error('--one needs --only ONE_FRAGMENT and --expect FULL_COMMIT_SHA');
  } else if (expect !== undefined) throw Error('--expect requires --one game or --one sim');
  // --part 2/4: the second of four shares of the checks, for simulators that run side by side (tools/check/verify-sim.mjs), or
  // with --all for a run in the game that goes on in pieces: a game that ends then costs one piece, not the whole run.
  const part = values.part === undefined ? null : /^([1-9]\d?)\/([1-9]\d?)$/.exec(values.part)?.slice(1).map(Number);
  if (values.part !== undefined && (!part || part[0] > part[1] || !sim && !all || only || one !== undefined))
    throw Error('--part K/N goes with --sim or --all, without --only or --one, K from 1 to N');
  return { only, one, expect, sim, all, ...(part && { part }) };
}

// One share of the checks. A module's checks stay together, in order: later ones may use what earlier ones set up. The
// shares are evened out by how long each module took in the last whole run (its evidence file), else by their number.
export function partOf(checks, [k, n], lastRun) {
  let took = {};
  try { took = JSON.parse(readFileSync(lastRun, 'utf8')).checks ?? {}; } catch { /* the first run: every check counts the same */ }
  const groups = new Map();
  for (const c of checks) {
    const g = groups.get(c.module) ?? groups.set(c.module, { list: [], ms: 0 }).get(c.module);
    g.list.push(c); g.ms += took[c.name]?.ms ?? 100;
  }
  // The last share also runs the storm of requests (tools/sim/stress.mjs), which counts as one more module (without times
  // of an earlier run every check counts 100 ms, and 15 s would leave that share empty).
  const shares = Array.from({ length: n }, (_, i) => ({ ms: i === n - 1 && Object.keys(took).length ? 15000 : 0, list: new Set() }));
  for (const g of [...groups.values()].sort((a, b) => b.ms - a.ms)) {
    const share = shares.reduce((a, b) => (b.ms < a.ms ? b : a));
    share.ms += g.ms; for (const c of g.list) share.list.add(c);
  }
  return shares[k - 1].list;
}

export function selectOne(checks, problems, { only, one, all }) {
  if (problems.length) throw Error('Incomplete language registry: resolve module problems first');
  const matches = checks.filter(c => c.name.includes(only[0]));
  if (matches.length !== 1) throw Error('Expected exactly one registered check; found ' + matches.length);
  const c = matches[0];
  if (c.in && !c.in.includes(one)) throw Error('Check does not target ' + one);
  if (c.changes && one === 'game' && !all) throw Error('This game check changes the scene and requires --all');
  return c;
}

// Compiled into ONE language script with a check from the local registry, not
// user-supplied code. Do not reconnect between a readiness read and the check.
async function observeCheck(expected, simulatorInstance, run) {
  const sim = expected === 'sim';
  const inspect = async () => {
    const ready = await game.readiness();
    if (ready?.source !== (sim ? 'simulator' : 'game')) return { reason: 'wrong-or-unavailable-runtime' };
    if (ready.state !== (sim ? 'rehearsal' : 'observed') ||
        ready.phase !== 'player-readable' || ready.liveWorldObserved !== !sim ||
        ready.executed !== false || !Array.isArray(ready.issues) || ready.issues.length)
      return { reason: 'player-not-confirmed' };
    const s = await game.status();
    if (s?.simulator !== sim || typeof s.instance !== 'string' || !s.instance ||
        (sim && s.instance !== simulatorInstance) ||
        !Number.isSafeInteger(s.build) || s.build < 1 || !Number.isSafeInteger(s.protocol) ||
        s.protocol < 4 || ready.evidence?.status?.build !== s.build ||
        ready.evidence.status.protocol !== s.protocol) return { reason: 'identity-unconfirmed' };
    return { build: s.build, instance: s.instance, protocol: s.protocol };
  };
  const before = await inspect();
  if (before.reason) return { stage: 'before', reason: before.reason };
  const outcome = await run();
  const after = await inspect();
  if (after.reason || after.instance !== before.instance || after.build !== before.build ||
      after.protocol !== before.protocol) return { stage: 'after', reason: after.reason || 'session-changed' };
  return { stage: 'checked', build: before.build, protocol: before.protocol, returnedTrue: outcome === true };
}

const digest = b => createHash('sha256').update(b).digest('hex');
const fingerprint = image => {
  if (typeof image?.data !== 'string' || !image.data) return null;
  const bytes = Buffer.from(image.data, 'base64');
  if (!bytes.length || bytes.toString('base64') !== image.data) return null;
  return { bytes: bytes.length, sha256: digest(bytes) };
};

export async function verifyOne(host, check, { one, expect }, simulatorInstance, diagnostic = () => {}) {
  if (one === 'sim' && (typeof simulatorInstance !== 'string' || !simulatorInstance))
    throw Error('Missing dedicated simulator identity');
  const code = 'return await (' + observeCheck.toString() + ')(' + JSON.stringify(one) + ',' +
    JSON.stringify(simulatorInstance ?? null) + ',async () => {\n' + check.code + '\n});';
  const id = randomUUID(), started = new Date().toISOString();
  const r = await host.run(code, { timeoutMs: 90000 });
  if (Array.isArray(r.logs) && r.logs.length) diagnostic(r.logs.join(' | ').slice(0,3000));
  if (r.error) diagnostic(String(r.error).slice(0,600));
  const value = r.ok === true ? r.value : null;
  const matched = value?.stage === 'checked' && Number.isSafeInteger(value.build) && value.build > 0 &&
    Number.isSafeInteger(value.protocol) && value.protocol >= 4;
  const attachments = Array.isArray(r.images) ? r.images.map(fingerprint) : [];
  const passed = matched && value.returnedTrue === true &&
    Array.isArray(r.checks) && r.checks.every(c => c?.ok === true) &&
    (!check.image || attachments.length > 0) && !attachments.includes(null) &&
    (check.imageCount === undefined || attachments.length === check.imageCount);
  // Only short, allowlisted fields enter the handoff. Full local logs may contain
  // installation paths and other private material; never embed them in JSON.
  return { schema: 'auteur.focused-check/1', id, started, ended: new Date().toISOString(),
    revision: expect, check: check.name, scriptSha256: digest(check.code), expectedRuntime: one,
    runtime: matched ? one : null, build: matched ? value.build : null, protocol: matched ? value.protocol : null,
    stage: matched ? 'checked' : ['before','after'].includes(value?.stage) ? value.stage : 'unknown',
    reason: ['wrong-or-unavailable-runtime','player-not-confirmed','identity-unconfirmed','session-changed']
      .includes(value?.reason) ? value.reason : passed ? null : matched ? 'check-or-attachment-failed' : 'unknown',
    boundariesMatched: matched, passed, attachments,
    storyModeConfirmed: null, visualConfirmed: null, cleanupConfirmed: null };
}
