// Take a description of the parts, not yesterday's handles, to another set.
// Only read ext.source and world.select. In particular do not even compile the saved code.
import { createHash, randomUUID } from 'node:crypto';

export const api = [{
  name: 'game.recipeCard', sig: 'game.recipeCard(name, parameters)',
  returns: '{ schema, name, parameters, digest }', required: ['schema','name','parameters','digest'],
  tags: ['recipe', 'reuse', 'ext.source', 'transfer', 'parameters', 'contract', 'roles'],
  summary: 'Offline. Describe an inspected local ext recipe by argument name, for game.castRecipe. Up to 8 arguments, including 1–4 distinct handle roles. Role kind ped, vehicle or object; optional model hash, owner, side or withinM from the player or another named role (from); ped driverOf names a vehicle role. Scalars: number with min and max, boolean, choice with choices. Returns JSON pinned to the local definition, not code, a cast, a permission or proof. No recipe runs or is saved.',
  example: 'return game.recipeCard("pairView", {guest:{kind:"ped"}, host:{kind:"ped",from:"guest",side:"left",withinM:5}, zoom:{kind:"number",min:1,max:4}})',
}, {
  name: 'game.castRecipe', sig: 'game.castRecipe(card, survey, { values = {}, pins = {} } = {})',
  returns: '{ state, executed:false, verified:false, blockers, assignments, viable, candidates, draft, sample, localCheck, review }',
  required: ['state','executed','verified','blockers','draft'],
  tags: ['recipe', 'reuse', 'ext.source', 'transfer', 'world.survey', 'match', 'cast', 'ambiguity'],
  summary: 'Offline. Recast a game.recipeCard against a supplied world.survey result. Give all scalar values by name. Counts distinct assignments satisfying every relationship together. Ambiguous? See viable handles per role, then use pins:{role:candidates[handle].pin} from that same sample. Only one supported assignment yields draft.args in ext argument order, with handles as strings. Never invokes the recipe. Check ext.source, prerequisites, permission, current identities, effects and restoration yourself. Not live or visual evidence.',
  example: 'const card=game.recipeCard("pairView",{guest:{kind:"ped"},host:{kind:"ped",from:"guest",side:"left",withinM:5},zoom:{kind:"number",min:1,max:4}}); return game.castRecipe(card, savedSurvey, {values:{zoom:2}})',
}];

const schema = 'auteur.recipe-card/1';
const digest = data => createHash('sha256').update(JSON.stringify(data)).digest('hex');
const role = p => ['ped','vehicle','object'].includes(p?.kind);
const nameOf = x => typeof x === 'string' && /^[a-z][A-Za-z0-9_]{1,40}$/.test(x);
const record = x => x && typeof x === 'object' && !Array.isArray(x);
const fields = (x, allowed) => record(x) && Object.keys(x).every(k => allowed.includes(k) && x[k] !== undefined);
const hash = x => typeof x === 'string' && /^0x[0-9A-F]{1,16}$/.test(x) && !/^0x0+$/.test(x);
const own = (o,k) => Object.hasOwn(o,k) ? o[k] : undefined;

// Rebuild with fixed key order so reformatting a JSON card does not break the binding.
function parametersFor(args, spec, fail) {
  if (!args.length || args.length > 8 || new Set(args).size !== args.length ||
      args.some(k => !/^[A-Za-z_$][\w$]{0,39}$/.test(k) || k in Object.prototype || k === 'toJSON') ||
      !fields(spec,args) || Object.keys(spec).length !== args.length)
    fail('describe each of the 1–8 distinct local argument names exactly once (up to 40 characters each).');
  const roles = args.filter(k => role(own(spec,k)));
  if (!roles.length || roles.length > 4) fail('use 1–4 handle roles of kind ped, vehicle or object.');
  const result = {};
  for (const k of args) {
    const p = { ...spec[k] };
    const bad = why => fail(k + ': ' + why);
    if (role(p)) {
      if (!fields(p,['kind','owner','model','from','side','withinM','driverOf']) ||
          (p.owner !== undefined && !['auteur','ambient','user'].includes(p.owner)) ||
          (p.model !== undefined && !hash(p.model))) bad('check kind, owner and model hash. Do not copy a handle.');
      if (p.side !== undefined && !['ahead','behind','left','right'].includes(p.side)) bad('side is ahead, behind, left or right.');
      if (p.withinM !== undefined && (!Number.isFinite(p.withinM) || p.withinM < 0 || p.withinM > 1e7)) bad('withinM is a nonnegative distance up to 1e7 metres.');
      if (p.from !== undefined && (!roles.includes(p.from) || p.from === k || (p.side === undefined && p.withinM === undefined)))
        bad('from names another role and needs side or withinM.');
      if (p.driverOf !== undefined && (p.kind !== 'ped' || !roles.includes(p.driverOf) || spec[p.driverOf].kind !== 'vehicle'))
        bad('driverOf links a ped to a vehicle role.');
    } else if (p.kind === 'number') {
      if (!fields(p,['kind','min','max']) || !Number.isFinite(p.min) || !Number.isFinite(p.max) || p.min > p.max)
        bad('give finite ordered min and max.');
    } else if (p.kind === 'choice') {
      if (!fields(p,['kind','choices']) || !Array.isArray(p.choices) || !p.choices.length || p.choices.length > 8 ||
          new Set(p.choices).size !== p.choices.length || [...p.choices].some(v => typeof v !== 'string' || !/^[A-Za-z][A-Za-z0-9 _-]{0,39}$/.test(v)))
        bad('give 1–8 distinct short labels in choices (letters first, then letters, digits, spaces, _ or -).');
      p.choices = [...p.choices];
    } else if (p.kind !== 'boolean' || !fields(p,['kind'])) bad('expected a role, number, choice or boolean.');
    result[k] = Object.fromEntries(Object.keys(p).sort().map(key => [key,p[key]]));
  }
  return result;
}

function sourceDigest(x, parameters) {
  // The text of the check matters, not when, where or whether somebody ran it.
  return digest([schema,x.name,x.args,x.code,x.check,x.summary,x.tags,x.prerequisites,x.cleanup,parameters]);
}

function sampleOf(survey, select, fail) {
  if (typeof select !== 'function') fail('world.select is unavailable.');
  select(survey); // validate original rows and handles; ignore supplied links and derived coordinates
  const {runtime,session,build,receivedAtMs} = survey.source;
  // This checks the declared input format, not that any addon produced the rows.
  if (survey.source.op !== 'world.discover') fail('need a world.survey() result reporting source.op "world.discover".');
  if (!['game','simulator'].includes(runtime) || typeof session !== 'string' || !/^[a-f0-9]{32}$/.test(session) ||
      !Number.isSafeInteger(build) || !Number.isSafeInteger(receivedAtMs) || receivedAtMs < 0 ||
      typeof survey.coverage?.complete !== 'boolean') fail('need a full survey with known session, build, time and coverage.');
  const handles = new Set(), ids = new Set();
  for (const n of [survey.me,...survey.nearby]) {
    // Decimal ledger IDs and the two handle cells can have redundant leading zeroes.
    const key = n.handle.split(':').map(x => BigInt(x).toString(16)).join(':');
    const id = n.id?.replace(/:0+(?=\d)/,':');
    if (key === '0:0' || handles.has(key) || (id && ids.has(id))) fail('ambiguous survey identity; resurvey.');
    handles.add(key);
    if (id) ids.add(id);
    if ((n.owner !== undefined && !['ambient','auteur','user'].includes(n.owner)) ||
        (n.isPlayer !== undefined && typeof n.isPlayer !== 'boolean')) fail('invalid survey owner or player report.');
  }
  return { source:'supplied', runtime, session, build, receivedAtMs, reportedComplete:survey.coverage.complete };
}

function solve(parameters, survey, sample, cardDigest, pins, select, blockers) {
  const keys = Object.keys(parameters).filter(k => role(parameters[k]));
  const rows = survey.nearby.filter(n => n.isPlayer !== true && hash(n.model));
  const trace = [survey.me,...survey.nearby].map(n => [n.handle,n.kind,n.model,n.id,n.owner,n.pos,n.headingDeg,n.driver,n.vehicle,n.isPlayer]);
  const scope = digest([cardDigest,sample,trace]);
  const pin = h => digest([scope,h]);
  const domains = {}, relations = [];
  for (const k of keys) {
    const {kind,owner,model,from,side,withinM,driverOf} = parameters[k];
    const filter = {kind,owner,model,role:driverOf ? 'driver' : undefined};
    if (!from) Object.assign(filter,{side,withinM});
    const matches = new Set(select(survey,filter).matches.map(n => n.handle));
    domains[k] = rows.filter(n => matches.has(n.handle) && (!Object.hasOwn(pins,k) || own(pins,k) === pin(n.handle)));
    if (!domains[k].length) blockers.push(k + (Object.hasOwn(pins,k) ? ': invalid or stale pin.' : ': no supported candidate in this sample.'));
    if (driverOf) relations.push([k,driverOf,(ped,car) => ped.vehicle === car.handle && car.driver === ped.handle]);
    if (from) {
      // Only precompute per anchor. Use world.select's own half-planes and unrounded 3D thresholds.
      const allowed = new Map();
      for (const n of rows) {
        if (n.kind !== parameters[from].kind || (side && n.headingDeg === undefined)) continue;
        allowed.set(n.handle,new Set(select(survey,{from:n.handle,side,withinM,kind}).matches.map(m => m.handle)));
      }
      relations.push([k,from,(item,anchor) => allowed.get(anchor.handle)?.has(item.handle)]);
    }
  }

  // At most 12P4 = 11,880 leaves. Count the whole feasible set, not just the first fit.
  const current = {}, viable = {}, used = new Set();
  for (const k of keys) viable[k] = new Set();
  let assignments = 0;
  function search(i) {
    if (i === keys.length) {
      assignments++;
      for (const k of keys) viable[k].add(current[k].handle);
      return;
    }
    const k = keys[i];
    for (const n of domains[k]) {
      if (used.has(n.handle)) continue;
      current[k] = n;
      if (relations.every(([a,b,ok]) => !current[a] || !current[b] || ok(current[a],current[b]))) {
        used.add(n.handle);
        search(i+1);
        used.delete(n.handle);
      }
      delete current[k];
    }
  }
  search(0);
  if (!assignments && keys.every(k => domains[k].length))
    blockers.push('No distinct joint cast meets all relations. Check anchor headings, driver reports and sample coverage.');
  if (assignments > 1) blockers.push('Ambiguous cast. Inspect viable handles; pin intended roles on this sample or refine the card.');
  const candidates = {};
  for (const n of rows) {
    if (keys.some(k => viable[k].has(n.handle)))
      candidates[n.handle] = {kind:n.kind,model:n.model,...(n.id ? {id:n.id} : {}),pin:pin(n.handle)};
  }
  for (const k of keys) viable[k] = [...viable[k]];
  return { assignments, viable, candidates };
}

export function install({globals,GtaError}) {
  const fail = why => { throw new GtaError('game.recipeCard / game.castRecipe: ' + why); };
  function source(name) {
    if (!nameOf(name) || typeof globals.ext?.source !== 'function') fail('use a local recipe name from ext.list().');
    return globals.ext.source(name);
  }
  function recipeCard(name, spec) {
    const x = source(name);
    const parameters = parametersFor(x.args,spec,fail);
    return { schema,name,parameters,digest:sourceDigest(x,parameters) };
  }
  function castRecipe(card, survey, opts = {}) {
    if (!fields(card,['schema','name','parameters','digest']) || card.schema !== schema ||
        typeof card.digest !== 'string' || !/^[a-f0-9]{64}$/.test(card.digest)) fail('expected a complete game.recipeCard result.');
    const x = source(card.name);
    const parameters = parametersFor(x.args,card.parameters,fail);
    if (sourceDigest(x,parameters) !== card.digest)
      fail('card or local recipe changed. Inspect ext.source again before making a new card.');
    const roles = x.args.filter(k => role(parameters[k]));
    const scalars = x.args.filter(k => !role(parameters[k]));
    if (!fields(opts,['values','pins'])) fail('use values and pins only.');
    const {values = {},pins = {}} = { ...opts };
    if (!fields(values,scalars) || !fields(pins,roles)) fail('supply only declared scalars in values and role pins in pins.');
    const blockers = [];
    for (const k of scalars) {
      const p = parameters[k], v = own(values,k);
      if (p.kind === 'number' ? !(Number.isFinite(v) && v >= p.min && v <= p.max) :
          p.kind === 'choice' ? !p.choices.includes(v) : typeof v !== 'boolean')
        blockers.push(k + ': missing or invalid ' + p.kind + ' value.');
    }
    const select = globals.world?.select;
    const sample = sampleOf(survey,select,fail);
    const result = solve(parameters,survey,sample,card.digest,pins,select,blockers);
    const draft = blockers.length ? null : { name:x.name, args:x.args.map(k => role(parameters[k]) ? result.viable[k][0] : values[k]) };
    return {
      state:draft ? 'draft' : 'blocked', executed:false, verified:false, blockers,
      ...result, draft, sample, localCheck:x.compatibility,
      review: [
        'Sample only. Not current identity, permission or proof. Read ext.source and confirm every parameter, prerequisite and cleanup step.',
        'Reinspect entities, allow one controller, verify fresh effects and restoration. Local author checks do not transfer.',
      ],
    };
  }
  return { into:{ game:{ recipeCard, castRecipe } } };
}

// Exercise both language entries in the simulator verifier with an isolated, temporary definition.
const probe = 'castTest_' + randomUUID().slice(0,8);
export const checks = [{
  name:'bind distinct roles in a supplied sample without invoking the recipe', in:['sim'],
  code:`
    const name="${probe}";
    if (ext.list().some(r=>r.name===name)) throw Error("recipe name already exists");
    await ext.define({name,args:["guest","host"],summary:"Check distinct roles without invoking this call.",code:"throw Error('not called')"});
    try {
      const card=game.recipeCard(name,{guest:{kind:"ped"},host:{kind:"ped",from:"guest",side:"left"}});
      const ped=i=>({kind:"ped",handle:"0x"+i+":0xA",pos:[i,0,0],model:"0xF",headingDeg:0});
      const result=game.castRecipe(card,{schema:"auteur.survey/1",me:ped(1),nearby:[ped(2),ped(3)],coverage:{complete:false},
        source:{op:"world.discover",runtime:"simulator",session:"a".repeat(32),build:1,receivedAtMs:10}});
      return !result.executed && result.draft?.args.join(",")==="0x3:0xA,0x2:0xA";
    } finally { ext.remove(name); }
  `,
}];
