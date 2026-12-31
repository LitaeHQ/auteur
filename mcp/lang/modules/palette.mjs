// Colour a collection of live parts without ever opting into a shared edit.
// Only materials.inspect/overrides/set/restore through the existing language calls.
// A changed binding is evidence of a binding, not a particular colour on screen.
import { createHash, randomUUID } from 'node:crypto';
import { colourPlan, describeSwatch, matchShaderLocal, parseColour } from './materials.mjs';

export const api = [
  {
    name: 'materials.palette',
    sig: 'materials.palette([{ target, shader: name | list | number, color }], { controls = [], apply = false } = {})',
    returns: '{ state, ok, edits, controls, isolationConfirmed, visualConfirmed: null, problems, undo, rollback? }',
    required: ['state', 'edits', 'controls', 'visualConfirmed', 'undo'],
    changes: 'only with apply:true: per-instance material overrides and temporary swatch props',
    tags: ['palette', 'materials', 'colour', 'color', 'recolour', 'glass', 'pink', 'windows', 'neon', 'emissive', 'isolation', 'control', 'swatch', 'undo'],
    summary: 'Preview an entire colour plan against live shaders without spawning or writing. Each target is an Entity. Select by role, name substring, hash, index, "all" or list. Splits mixed selections into emissive RGB and opaque textures of the exact colour (edits[].exact; without the texture tool the nearest swatch, which names can share). Requires clean targets and no shared overrides. apply:true requires instance scope, checks every binding again after the last edit and compares any untouched copies in controls. Missing controls leave isolation unknown. Verified means mechanical readback, not visual colour. Inspect pictures. On failure check problems, rollback and any remaining undo token.',
    example: 'const g = await spawn.model("ds_13_bglass02"); try { return await materials.palette([{ target: g, shader: "glass", color: "pink" }]); } finally { await g.delete(); }',
  },
  {
    name: 'materials.undoPalette',
    sig: 'materials.undoPalette(resultOrToken)',
    returns: '{ state, ok, restored, pending, problems, undo }',
    required: ['state', 'restored', 'pending'],
    changes: 'restores only the tracked palette targets, guarding against intervening edits',
    tags: ['materials', 'palette', 'restore', 'rollback', 'undo', 'revert'],
    summary: 'Pass the palette result or its undo token to release those instance overrides and check their original bindings. Refuses to clear a different or subsequently modified clone. Retry a partial undo with the same token in this language host.',
    example: 'const g = await spawn.model("ds_13_bglass02"); try { const r = await materials.palette([{ target: g, shader: "glass", color: "cyan" }], { apply: true }); return r.undo ? await materials.undoPalette(r) : r; } finally { await g.delete(); }',
  },
];

const EMISSION = '0x7ab0fd74';
const id = x => String(x).toLowerCase();
const validId = x => typeof x === 'string' && /^0x[0-9a-f]+$/i.test(x) && !/^0x0+$/i.test(x);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const rgb = v => Array.isArray(v) && v.length === 3 && v.every(Number.isFinite);
const close = (a, b) => rgb(a) && rgb(b) && a.every((v, i) => Math.abs(v - b[i]) <= 0.0001);
const key = (i, hash) => i + ':' + id(hash);

// Ignore elapsed time and shader addresses, but include every reported texture,
// decoded value and override flag. When checking for collateral edits, omit only
// the specific slots we just changed. No claim about undecodable values.
function signature(m, skip) {
  const values = m.shaders.map(s => [
    s.index, s.hash,
    s.textures.filter(t => !skip?.has(key(s.index, t.paramHash))),
    s.params.filter(p => !skip?.has(key(s.index, p.hash))),
  ]);
  // In the simulator sharedShaderGroup echoes the active group, even after cloning.
  const identity = [m.entity, m.modelKey, m.drawable];
  if (!skip) identity.push(m.sharedShaderGroup, m.shaderGroup, m.clonedInstance);
  return createHash('sha256').update(JSON.stringify([identity, values])).digest('hex');
}

function route(s) {
  const p = s.params.filter(p => id(p.hash) === EMISSION);
  if (s.role === 'emissive' || p.length) {
    if (p.length !== 1 || !p[0].decoded || !rgb(p[0].value)) return { problem: 'missing readable emissive RGB' };
    return { route: 'emissive_constant', hash: EMISSION, before: p[0].value };
  }
  // The slot a flat colour goes in: DiffuseTex, or the first layer's own on a layered shader.
  const plan = colourPlan(s), t = plan.base?.length ? s.textures.filter(t => id(t.paramHash) === id(plan.base[0])) : [];
  if (['replace', 'palette', 'liquid'].includes(plan.via)) return { problem: 'its colour does not go in a texture that can be compared before and after: use entity.setMaterial({ shader: ' + s.index + ', color })' };
  if (t.length !== 1 || !t[0].bound || !validId(t[0].texObj)) return { problem: 'missing readable, bound DiffuseTex' + (plan.why ? ` (${plan.why})` : '') };
  return { route: 'texture_colour', hash: id(plan.base[0]), before: t[0].texObj };
}
// Every slot setMaterial may write on a shader for one colour. Anything else that changes is a collateral edit.
const written = s => { const p = colourPlan(s); return [EMISSION, ...(p.base || []), ...(p.overlay || []), ...(p.factor || []), ...(p.set || []), ...(p.grey ? [p.grey] : [])]; };

function inspectResult(job, result) {
  const { rows, route } = job;
  const changes = result.changes || [];
  const fail = why => { throw new Error(why + (result.warnings?.length ? ': ' + result.warnings.join('; ') : '')); };
  // A nearest colour is partial for setMaterial. Here it is a plan that was shown as such: what counts is that it was bound.
  // So is a light whose picture could not be made white: its colour is what was planned, and that was written.
  const settled = result.state === 'verified' || (result.route === 'emissive_constant' && result.writes === 'verified' && !result.temporarySource && result.perShader?.some(s => s.result === 'multiplied') && result.perShader.every(s => ['exact', 'multiplied'].includes(s.result))) || (result.route === 'texture_swatch' && !result.temporarySource && result.perShader?.length > 0 && result.perShader.every(s => s.result === 'nearest'));
  if (result.entity !== job.target.m.entity || !settled || result.scope !== 'per_instance' || result.clonedInstance !== true ||
      !(result.route === route || (route === 'texture_colour' && result.route === 'texture_swatch')) ||
      changes.length < rows.length || changes.some(c => !c.confirmed) || result.confirmed !== changes.length || result.changedCount !== changes.length ||
      changes.some(c => !rows.some(r => r.index === c.shaderIndex))) fail('not every requested shader was confirmed per-instance');
  for (const row of rows) {
    const c = changes.find(c => c.shaderIndex === row.index && id(c.paramHash) === row.hash);
    if (!c?.confirmed) fail('missing confirmation for shader ' + row.index);
    row.scope = result.scope;
    if (row.route === 'texture_colour') {
      const expected = c.askedTexObj;
      row.exact = result.route === 'texture_colour';
      if (row.exact) delete row.swatch;
      if (!validId(expected) || c.afterTexObj !== expected || (!row.exact && result.swatchModel !== row.swatch.model)) fail('colour source and binding differ');
      row.expected = expected;
    } else {
      if (!close(row.rgb, c.after)) fail('emissive RGB did not match');
      row.expected = row.rgb;
    }
  }
}

function measure(row, m) {
  const s = m.shaders.find(s => s.index === row.index);
  const binding = s && route(s);
  row.after = binding?.before ?? null;
  row.changed = row.after === null ? null : !same(row.before, row.after);
  row.confirmed = !!(row.expected && binding?.route === row.route && m.clonedInstance &&
    (row.route === 'texture_colour' ? row.expected === row.after : close(row.expected, row.after)));
  return row.confirmed;
}

export function install({ Entity, GtaError, handleOf, globals, E }) {
  // A token never contains or accepts a caller's list of handles to restore.
  const history = new Map();
  let busy = false;
  const exclusive = async work => {
    if (busy) throw new GtaError('A material palette is still running. Await it before starting another.');
    busy = true;
    try { return await work(); } finally { busy = false; }
  };
  function require(ok, why) { if (!ok) throw new GtaError('materials.palette: ' + why); }
  function options(o, keys) {
    require(o && typeof o === 'object' && !Array.isArray(o), 'expected an options object');
    for (const k of Object.keys(o)) require(keys.includes(k), 'unknown field "' + k + '"; use ' + keys.join(', '));
  }
  function parse(edits, opts) {
    options(opts, ['apply', 'controls']);
    const { apply = false, controls = [] } = opts;
    require(typeof apply === 'boolean', 'apply must be true or false');
    require(Array.isArray(controls) && [...controls].every(c => c instanceof Entity), 'controls must be a list of entities');
    require(Array.isArray(edits) && edits.length, 'pass a nonempty list of {target, shader, color}');
    const requests = [...edits].map(e => {
      options(e, ['target', 'shader', 'color', 'colour']);
      require(e.target instanceof Entity, 'target must be an entity');
      const selectors = Array.isArray(e.shader) ? [...e.shader] : [e.shader];
      require(selectors.length && selectors.every(x => (Number.isInteger(x) && x >= 0) || (typeof x === 'string' && x.trim())),
        'select a nonempty shader role, name, hash, index or list');
      require((e.color === undefined) !== (e.colour === undefined), 'pass exactly one of color or colour');
      const raw = e.color ?? e.colour;
      const color = Array.isArray(raw) ? [...raw] : raw;
      const parsed = parseColour(color, 'materials.palette', GtaError);
      require(parsed.rgba.every(v => Number.isFinite(v) && v >= 0 && v <= 1) && parsed.rgba[3] === 1,
        'use an opaque colour: RGB 0..1 or 0..255, a name or #RRGGBB');
      return { entity: e.target, selectors, color, parsed };
    });
    return { apply, requests, controls: [...controls] };
  }
  async function read(e) {
    const m = await e.materials();
    require(m.state === 'verified' && m.entity && m.shaders?.length && m.shaderCount === m.shaders.length &&
      validId(m.shaderGroup) && validId(m.sharedShaderGroup) && typeof m.clonedInstance === 'boolean' &&
      m.shaders.every(s => Number.isInteger(s.index) && Array.isArray(s.params) && Array.isArray(s.textures)),
      'incomplete material readback for ' + e.handle);
    for (const s of m.shaders) s.of = m.kind;  // colourPlan: a car's paint is not a prop's
    return m;
  }
  async function noShared() {
    // Entity.restoreMaterials may also clear shared edits. Do not mix the two.
    const r = await globals.materials.overrides();
    require(r.state === 'verified' && Array.isArray(r.overrides) && r.overrides.length === r.count &&
      r.overrides.every(x => x.scope === 'per_instance'), 'check materials.overrides(): shared or unknown edits are not safe to restore');
  }
  async function plan(input, report) {
    const targets = new Map(), witnesses = new Map(), jobs = [];
    // Resolve player handles once. A later story character switch must not redirect an edit.
    async function record(handle) {
      const ref = new Entity(handle);
      const m = await read(ref);
      require(m.clonedInstance === false && m.shaderGroup === m.sharedShaderGroup, handle + ' already has a clone or is not on its shared model');
      return { handle, ref, m, original: signature(m) };
    }
    await noShared();
    for (const request of input.requests) {
      const { entity, selectors, color, parsed } = request;
      const handle = await handleOf(entity);
      let target = targets.get(handle);
      if (!target) {
        target = await record(handle);
        require(target.m.perInstance?.canCloneShaderGroup === true, handle + ' cannot be edited per-instance');
        require(![...targets.values()].some(t => t.m.entity === target.m.entity), 'use one handle spelling per target');
        targets.set(handle, target);
        target.slots = new Set();
        target.rows = [];
      }
      const shaders = target.m.shaders;
      for (const sel of selectors) {
        if (!shaders.some(s => matchShaderLocal(s, sel))) {
          report.problems.push(handle + ': no shader "' + sel + '"; available: ' + shaders.map(s => s.index + ':' + (s.role || s.name || s.hash)).join(', '));
        }
      }
      const groups = new Map();
      for (const s of shaders.filter(s => matchShaderLocal(s, selectors))) {
        const binding = route(s);
        const label = handle + ' shader ' + s.index;
        if (binding.problem) { report.problems.push(label + ': ' + binding.problem); continue; }
        if (target.rows.some(r => r.index === s.index)) { report.problems.push(label + ' selected twice'); continue; }
        const row = { target: handle, index: s.index, role: s.role, ...binding, rgb: parsed.rgba.slice(0, 3),
          ...(binding.route === 'texture_colour' ? { swatch: describeSwatch(parsed) } : {}), confirmed: null };
        target.rows.push(row);
        report.edits.push(row);
        if (!groups.has(row.route)) groups.set(row.route, []);
        groups.get(row.route).push(row);
      }
      for (const [route, rows] of groups) jobs.push({ target, rows, route, color });
    }
    for (const control of input.controls) {
      const w = await record(await handleOf(control));
      require(!witnesses.has(w.m.entity) && ![...targets.values()].some(t => t.m.entity === w.m.entity), 'controls must be distinct from each other and the targets');
      const matches = [...targets.values()].filter(t => t.m.sharedShaderGroup === w.m.sharedShaderGroup && t.m.modelKey === w.m.modelKey);
      require(matches.length, w.handle + ' is not an untouched copy of a target model');
      w.row = { handle: w.handle, targets: matches.map(t => t.handle), unchanged: null };
      report.controls.push(w.row);
      witnesses.set(w.m.entity, w);
    }
    return { targets, witnesses, jobs };
  }
  async function restore(token) {
    const set = history.get(token);
    if (!set || set.world !== E._helloKey) throw new GtaError('materials.undoPalette: use an open palette result or token from this game and language host');
    const restored = [], released = [], problems = [];
    for (const [handle, snap] of [...set.pending].reverse()) {
      try {
        const ref = new Entity(handle);
        const current = await read(ref);
        const now = signature(current);
        if (now !== snap.original) {
          require(snap.post && now === snap.post && current.clonedInstance,
            'material state changed or ownership unknown; refusing to clear this clone');
          await noShared();
          const r = await ref.restoreMaterials();
          require(r.state === 'verified' && r.restored === 1 && r.stale === 0 && r.failed === 0,
            'clone release not confirmed; inspect materials.overrides()');
        }
        released.push(handle);
      } catch (e) { problems.push(handle + ': ' + e.message); }
    }
    // Read every target and witness after the last release, not halfway through.
    for (const handle of released) {
      try {
        require(signature(await read(new Entity(handle))) === set.pending.get(handle).original, 'original bindings not restored');
        restored.push(handle);
        set.pending.delete(handle);
      } catch (e) { problems.push(handle + ': ' + e.message); }
    }
    for (const { handle, original } of set.controls) {
      try { require(signature(await read(new Entity(handle))) === original, 'control differs from original'); }
      catch (e) { problems.push(handle + ': ' + e.message); }
    }
    const ok = !problems.length;
    if (!set.pending.size) history.delete(token);
    return { state: ok ? 'verified' : 'partial', ok, restored, pending: [...set.pending.keys()], problems, undo: set.pending.size ? token : null };
  }
  async function palette(edits, opts = {}) {
    const input = parse(edits, opts);
    const report = { state: 'refused', ok: false, edits: [], controls: [], isolationConfirmed: null, visualConfirmed: null, problems: [], undo: null };
    let planResult;
    try { planResult = await plan(input, report); }
    catch (e) { report.problems.push(e.message); }
    if (report.problems.length) return report;
    if (!input.apply) return { ...report, ok: true, state: 'planned' };
    const { targets, witnesses, jobs } = planResult;
    const pending = new Map();
    const token = 'palette:' + randomUUID();
    // A reconnect to another world invalidates the old handles and tokens.
    for (const [k, item] of history) if (item.world !== E._helloKey) history.delete(k);
    const controls = [...witnesses.values()].map(({ handle, original }) => ({ handle, original }));
    history.set(token, { world: E._helloKey, pending, controls });
    report.undo = token;
    try {
      for (const job of jobs) {
        const { target: t, rows } = job;
        const { handle, ref, original } = t;
        const snap = pending.get(handle) || { original };
        require(signature(await read(ref)) === (snap.post || original), handle + ' changed since planning');
        pending.set(handle, snap);
        for (const row of rows) for (const h of written(t.m.shaders.find(s => s.index === row.index))) t.slots.add(key(row.index, h));
        // Capture the clone even when the setter lost its reply after writing.
        // Never take ownership of an edit outside our selected slots.
        let result;
        try {
          result = await ref.setMaterial({ shader: rows.map(r => r.index), color: job.color, scope: 'instance' });
          if (result.temporarySource) report.temporarySource = result.temporarySource;
        } finally {
          const post = await read(ref);
          if (post.clonedInstance && post.shaderGroup !== t.m.shaderGroup &&
              signature(post, t.slots) === signature(t.m, t.slots)) snap.post = signature(post);
        }
        inspectResult(job, result);
        require(snap.post, handle + ' did not retain an isolated clone');
      }
    } catch (e) {
      report.problems.push(e.message);
      if (e.temporarySource) report.temporarySource = e.temporarySource;
    }

    // Only the final observations count. Editing the last part can undo the first.
    for (const t of targets.values()) {
      if (!pending.has(t.handle)) continue;
      try {
        const m = await read(t.ref);
        const matched = t.rows.map(row => measure(row, m));
        if (!matched.every(Boolean) || signature(m) !== pending.get(t.handle).post) report.problems.push(t.handle + ': final material readback differs');
      } catch (e) { report.problems.push(t.handle + ': ' + e.message); }
    }
    for (const w of witnesses.values()) {
      try {
        w.row.unchanged = signature(await read(w.ref)) === w.original;
        if (!w.row.unchanged) report.problems.push(w.handle + ': control changed');
      } catch (e) { report.problems.push(w.handle + ' control: ' + e.message); }
    }
    const covered = [...targets.keys()].every(h => report.controls.some(c => c.targets.includes(h) && c.unchanged));
    if (report.controls.some(c => c.unchanged === false)) report.isolationConfirmed = false;
    else if (covered && !report.problems.length && report.edits.every(r => r.changed)) report.isolationConfirmed = true;
    if (!report.problems.length) return { ...report, state: 'verified', ok: true };
    try { report.rollback = await restore(token); }
    catch (e) { report.rollback = { ok: false, state: 'partial', pending: [...pending.keys()], problems: [e.message], undo: token }; }
    report.undo = report.rollback.undo;
    report.state = report.rollback.ok && !report.temporarySource ? 'failed' : 'partial';
    return report;
  }
  // The MCP text limit can cut off a long shader list. Keep the token, rollback,
  // temporary source and isolation verdict ahead of any unbounded detail.
  const summaryFirst = ({ problems, controls, edits, ...summary }) => ({ ...summary, problems, controls, edits });
  return { into: { materials: {
    palette: (edits, opts) => exclusive(() => palette(edits, opts)).then(summaryFirst),
    undoPalette: result => exclusive(() => restore(typeof result === 'string' ? result : result?.undo)),
  } } };
}

export const checks = [
  { name: 'materials palette previews before writing, compares the second copy and restores both colour routes', in: ['sim'], changes: true,
    code: `
      const p = await me.pos(), parts = [];
      try {
        for (const model of ["ds_13_bglass02", "ds_13_bglass02", "prop_am_sign_neon_bar_01a"])
          parts.push(await spawn.model(model, { at: [p[0] + 4 + 4 * parts.length, p[1], p[2]] }));
        const [panel, copy, sign] = parts;
        const requests = [{ target: panel, shader: "glass", color: "pink" }, { target: sign, shader: "all", color: "blue" }];
        const preview = await materials.palette(requests, { controls: [copy] });
        const clean = !(await panel.materials()).clonedInstance;
        const r = await materials.palette(requests, { controls: [copy], apply: true });
        const u = r.undo && await materials.undoPalette(r);
        log(preview.state, r, u);
        return clean && preview.state === "planned" && r.state === "verified" && r.controls[0].unchanged &&
          r.isolationConfirmed === null && r.visualConfirmed === null && r.edits.length === 3 &&
          r.edits.every(e => e.changed && e.confirmed) && u.ok && u.restored.length === 2;
      } finally { for (const part of parts) await part.delete(); }` },
  { name: 'game: one glass panel beside an untouched copy, check bindings then restore', in: ['game'], changes: true, image: true, imageCount: 3,
    code: `
      const p = await me.pos(), a = (await me.heading()) * Math.PI / 180;
      const centre = [p[0] - 10 * Math.sin(a), p[1] + 10 * Math.cos(a), p[2] + 0.6];
      const prefix = "auteur-shot-palette-" + Date.now() + "-";
      const parts = [], removed = [], frames = [];
      const frame = async label => {
        const f = await shot({ focus: centre, distance: 12, height: 2, fresh: true, save: prefix + label + ".jpg" });
        frames.push({ saved: !!f.saved, framingVerified: f.framingVerified, framingEvidence: f.framingEvidence, opticalFocusVerified: f.opticalFocusVerified,
          via: f.via, minimized: f.window?.minimized, freshRequested: f.freshRequested, freshNote: f.freshNote, clockMs: f.frame?.clockMs });
      };
      let preview, r, u;
      try {
        for (const side of [-2.5, 2.5]) {
          const at = [centre[0] + side * Math.cos(a), centre[1] + side * Math.sin(a), centre[2] - 1];
          const panel = await spawn.model("ds_13_bglass02", { at, heading: a * 180 / Math.PI });
          parts.push(panel);
          await panel.freeze(true);
        }
        const edits = [{ target: parts[0], shader: "glass", color: "pink" }], controls = [parts[1]];
        preview = await materials.palette(edits, { controls });
        if (preview.state === "planned") {
          await frame("before");
          r = await materials.palette(edits, { controls, apply: true });
          try { if (r.ok) await frame("applied"); }
          finally { if (r.undo) u = await materials.undoPalette(r); }
          if (u?.ok) await frame("restored");
        }
      } finally {
        for (const e of parts) removed.push(await e.delete().then(d => d.deleted, () => false));
        log(prefix, r?.state, r?.edits[0]?.before, r?.edits[0]?.after, "control", r?.isolationConfirmed,
          "undo", u?.state, "deleted", removed, "review pictures separately");
        log(preview, r, u);
        log("capture evidence", frames);
      }
      return preview.state === "planned" && r?.ok && r.edits.every(e => e.changed && e.confirmed) &&
        r.isolationConfirmed === true && r.visualConfirmed === null && u?.ok && u.restored.length === 1 &&
        removed.length === 2 && removed.every(Boolean) && frames.length === 3 && frames.every((f, i) => f.saved && f.framingVerified === true && f.framingEvidence?.source === "director-projection-and-raycast" &&
          f.framingEvidence?.synchronizedToCapture === false && f.framingEvidence?.aimVerified === true &&
          f.framingEvidence?.rendering === true && f.framingEvidence?.onScreen === true &&
          f.framingEvidence?.occlusionChecked === true && f.framingEvidence?.occluded === false && f.opticalFocusVerified === null &&
          f.via === "helper" && f.freshRequested === true && !f.freshNote && f.minimized === false &&
          Number.isFinite(f.clockMs) && f.clockMs > (i === 0 ? 0 : frames[i - 1].clockMs));` },
];
