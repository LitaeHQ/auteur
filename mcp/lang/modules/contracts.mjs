// Check a proposed call vocabulary, not a script. Reference names, receiver notation,
// and callable bindings are different things. Do not execute a candidate to find out.
import { isProxy } from 'node:util/types';
import { commandEntry } from '../scene-routes.mjs';
import { planScene } from './plan.mjs';

export const api = [{
  name: 'game.contracts',
  sig: 'await game.contracts(calls, { maxChars = 7000 } = {})',
  returns: '{ executed: false, available, unresolved, references, note }',
  required: ['executed', 'available', 'unresolved', 'references', 'note'],
  tags: ['offline', 'discover', 'reference', 'help', 'signature', 'options', 'examples', 'evidence', 'cleanup'],
  summary: 'Check exact call names and fetch their signatures, results and examples in one bounded offline read. Pass 1–8 names, e.g. plan.steps.map(s => s.use); use Entity.pos notation for instance methods. Shared help appears once. Includes individual game.plan cautions where reviewed; never executes, validates arguments or proves live support. Check unresolved and omitted fields; use help for details. Return alone; maxChars 4096–13000.',
  example: 'return await game.contracts(["capture.start", "cam.orbit", "capture.stop", "Entity.pos"])',
}];

const classes = new Set(['Entity', 'Vehicle', 'Ped', 'Group', 'Assembly']);
const own = (obj, key) => obj == null ? undefined : Object.getOwnPropertyDescriptor(obj, key)?.value;
const valid = name => typeof name === 'string' && name.length <= 64 && /^[A-Za-z]\w*(?:\.[A-Za-z]\w*)*$/.test(name);

// Help intentionally tolerates case errors, bundled names, and lowercase receiver
// placeholders. Never turn that tolerance into a claim that the spelling runs.
function resolve(ctx, registry, name) {
  const entry = commandEntry(registry, name);
  // A proposal can use me.pos or Vehicle.pos. Only borrow Entity.pos if
  // that very method is inherited, not if the subclass replaced it.
  if (!entry && /^(?:me|Ped|Vehicle)\.\w+$/.test(name)) {
    const [base, method] = name.split('.');
    let proto = ctx[base === 'me' ? 'Player' : base]?.prototype;
    while (proto && !Object.hasOwn(proto, method)) {
      proto = Object.getPrototypeOf(proto);
      const parent = ['Ped', 'Entity'].find(k => ctx[k]?.prototype === proto);
      if (!parent || !Object.hasOwn(proto, method)) continue;
      const via = parent + '.' + method;
      const inherited = resolve(ctx, registry, via);
      if (inherited.entry) return { ...inherited, instance: base !== 'me', via };
    }
  }
  if (!entry || entry.dynamic) return { reason: 'no static reference' };
  const names = new Set([entry.name]);
  const receiver = entry.name.split('.')[0];
  for (const method of entry.contract?.methods || []) {
    if (classes.has(receiver) && method.startsWith(receiver.toLowerCase() + '.'))
      names.add(receiver + method.slice(receiver.length));
    else names.add(method);
  }
  if (classes.has(entry.name))
    for (const [, member] of entry.sig.matchAll(/(?:^|\s)\.(\w+)\(/g)) names.add(entry.name + '.' + member);

  const actual = names.has(name) ? name : [...names].find(m => m.toLowerCase() === name.toLowerCase());
  if (!actual || !valid(actual)) return { reason: 'no exact reference' };
  const [base, ...members] = actual.split('.');
  const instance = classes.has(base);
  if (instance && !members.length) return { reason: 'class, not method', help: entry.name };
  // Only data properties. Do not invoke accessors, ask for a player, construct
  // receivers, expand native proxies, or inspect a recipe outside the static API.
  let value = instance ? ctx[base]?.prototype : base === 'me' ? ctx.Player?.prototype : own(ctx.globals, base);
  for (const key of members) {
    if (isProxy(value) && typeof value !== 'function') { value = undefined; break; }
    value = own(value, key);
  }
  if (typeof value !== 'function') return { reason: 'binding not confirmed', help: entry.name };
  if (actual !== name) return { reason: 'use exact spelling', instead: actual };
  return { entry, instance };
}

// Take evidence and recovery advice from the planner, not from guessed pairings
// such as "set"/"reset". This is an independent lookup, NOT a multi-step plan.
function guidance(name, registry) {
  if (!name.includes('.')) return null;
  const p = planScene([name], {}, registry);
  if (p.state === 'blocked') return { blockers: p.blockers };
  const { need, proof, verify, close, loss } = p.steps[0];
  const undo = p.finally[0];
  return { need, proof, ...(verify.length && { verify }), ...(close && { close }), ...(loss && { loss }),
    ...(undo && { undo: undo.use, restore: undo.restore }) };
}

export function contracts(ctx, registry, calls, options = {}) {
  const fail = why => { throw new ctx.GtaError('game.contracts: ' + why); };
  if (isProxy(calls) || !Array.isArray(calls) || !calls.length || calls.length > 8)
    fail('pass an array of 1–8 exact call names');
  if (!options || typeof options !== 'object' || isProxy(options) || Array.isArray(options) ||
      Reflect.ownKeys(options).some(k => k !== 'maxChars')) fail('only maxChars is supported');
  const maxChars = Object.hasOwn(options, 'maxChars') ? own(options, 'maxChars') : 7000;
  if (!Number.isInteger(maxChars) || maxChars < 4096 || maxChars > 13000)
    fail('maxChars must be an integer from 4096 to 13000');

  const available = [], unresolved = [], references = [];
  const result = { executed: false, available, unresolved, references,
    note: 'Static bindings only. Grouped returns/examples belong to the help entry, not each method. Missing advice is not safety. Use help for omissions and game.plan for order. Check identity, permissions, live outcome and cleanup.' };
  const seen = new Set(), docs = new Map(), advice = [];
  for (let i = 0; i < calls.length; i++) {
    const name = own(calls, i);
    if (!valid(name)) fail('use exact names of up to 64 characters, without arguments or code');
    if (seen.has(name)) continue;
    seen.add(name);
    const { entry, instance, via, ...problem } = resolve(ctx, registry, name);
    if (!entry) { unresolved.push({ name, ...problem }); continue; }
    const row = { name, help: entry.name, ...(instance && { instance: true }), ...(via && { via }) };
    available.push(row);
    const guide = guidance(via || name, registry);
    if (guide) {
      row.guide = 'omitted';
      advice.push([row, guide]);
    }
    if (!docs.has(entry)) {
      const ref = { name: entry.name, omitted: [] };
      references.push(ref);
      const { sig, returns, summary, example } = entry;
      const fields = { sig, returns, summary, example };
      docs.set(entry, { ref, fields });
      ref.omitted = Object.keys(fields).filter(k => fields[k]);
    }
    // Required fields are enforced by the engine only on the primary name.
    if (entry.name === name && entry.contract?.verify?.required?.length)
      row.required = [...entry.contract.verify.required];
  }

  // Account for indentation/escaping in the actual run tool and for ser's
  // per-string cap. Never chop an example, weaken a caution or lose a miss.
  const fits = () => JSON.stringify(result, null, 1).length <= maxChars;
  if (!fits()) fail('index exceeds maxChars; request fewer methods');
  function addFields(keys) {
    for (const key of keys) for (const { ref, fields } of docs.values()) {
      if (!ref.omitted.includes(key) || fields[key].length > 6000) continue;
      const pending = ref.omitted;
      ref[key] = fields[key];
      ref.omitted = pending.filter(k => k !== key);
      if (!fits()) { delete ref[key]; ref.omitted = pending; }
    }
  }
  addFields(['sig', 'returns']);
  for (const [row, guide] of advice) {
    row.guide = guide;
    if (!fits()) row.guide = 'omitted';
  }
  addFields(['summary', 'example']);
  return result;
}

export function install(ctx) {
  return { into: { game: { async contracts(calls, options) {
    // The registry itself is constructed from these modules.
    const { API } = await import('../api.mjs');
    return contracts(ctx, API, calls, options);
  } } } };
}

export const checks = [{
  name: 'contracts: distinguish a reference group, exact members and missing calls without running any',
  code: 'const r = await game.contracts(["capture.start","capture.stop","capture.nonexistent"]); return !r.executed && r.available.length === 2 && r.unresolved.length === 1 && r.references.length === 1 && r.references[0].name === "capture.clip"',
}];
