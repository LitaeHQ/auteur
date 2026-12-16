// Runtime material inspection, per-instance shaderGroup cloning, constant editing, and GPU texture swapping
// (addon/src/engine/materials.cpp).
//
// Name table policy:
//   The 860 shader preset names and 76 parameter names from presets.spsdb are NOT tracked in git.
//   Generate mcp/knowledge/data/material-names.json on your machine with:
//     node tools/extract-material-names.mjs
//   When present, this module enriches every hash with its name and lets callers select shaders/params by name.
//   When absent, everything still works by 0xXXXXXXXX hash and core families (glass, emissive, surface, DiffuseTex, ...).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const NAMES_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'knowledge', 'data', 'material-names.json');
const EXTRACT_HINT = 'material name table not generated yet (showing hashes and core names only) — run: node tools/extract-material-names.mjs';

let _nameTable = null;
function loadNameTable() {
  if (_nameTable) return _nameTable;
  const tbl = {
    loaded: false,
    shaders: Object.create(null),
    params: Object.create(null),
    shaderNameToHashes: Object.create(null),
    paramNameToHash: Object.create(null),
  };
  try {
    if (fs.existsSync(NAMES_PATH)) {
      const raw = JSON.parse(fs.readFileSync(NAMES_PATH, 'utf8'));
      if (raw && typeof raw.shaders === 'object') {
        for (const [h, nm] of Object.entries(raw.shaders)) {
          const key = h.toUpperCase();
          tbl.shaders[key] = nm;
          const low = String(nm).toLowerCase();
          (tbl.shaderNameToHashes[low] ||= []).push(key);
        }
      }
      if (raw && typeof raw.params === 'object') {
        for (const [h, nm] of Object.entries(raw.params)) {
          const key = h.toUpperCase();
          tbl.params[key] = nm;
          tbl.paramNameToHash[String(nm).toLowerCase()] = key;
        }
      }
      tbl.loaded = true;
    }
  } catch {
    // Fall back cleanly to hashes + core addon names
  }
  _nameTable = tbl;
  return tbl;
}

function classifyRole(name) {
  const s = String(name || '').toLowerCase();
  if (!s) return 'unknown';
  if (s.includes('glass') || s.includes('window')) return 'glass';
  if (s.includes('emissive')) return 'emissive';
  if (s.includes('decal')) return 'decal';
  if (s.includes('vehicle')) return 'vehicle';
  if (s.includes('ped') || s.includes('cloth') || s.includes('hair')) return 'ped';
  if (s.includes('water')) return 'water';
  if (s.includes('foliage') || s.includes('tree') || s.includes('grass')) return 'foliage';
  return 'surface';
}

const COLOURS = {
  pink: [1.0, 0.2, 0.7, 1.0],
  hotpink: [1.0, 0.08, 0.58, 1.0],
  magenta: [1.0, 0.0, 1.0, 1.0],
  red: [1.0, 0.05, 0.05, 1.0],
  orange: [1.0, 0.45, 0.0, 1.0],
  yellow: [1.0, 0.9, 0.05, 1.0],
  green: [0.05, 0.9, 0.2, 1.0],
  cyan: [0.0, 0.95, 1.0, 1.0],
  blue: [0.08, 0.35, 1.0, 1.0],
  purple: [0.6, 0.1, 1.0, 1.0],
  white: [1.0, 1.0, 1.0, 1.0],
  black: [0.02, 0.02, 0.02, 1.0],
  gold: [1.0, 0.8, 0.15, 1.0],
};

// Built-in solid-colour swatch props in GTA VI whose DiffuseTex can be swapped onto unlit standard / glass shaders.
// Spawned briefly out of sight, copied via grmShader::SetTexture (which AddRefs the external texture ref), then deleted.
const SWATCH_MODELS = {
  pink:    { model: 'prop_am_cs_stripper_one_piece_01a', rgb: [1.0, 0.2, 0.7] },
  hotpink: { model: 'prop_am_cs_stripper_one_piece_01a', rgb: [1.0, 0.08, 0.58] },
  magenta: { model: 'prop_am_cs_stripper_one_piece_01a', rgb: [1.0, 0.0, 1.0] },
  red:     { model: 'le_led_diode_02_red', rgb: [1.0, 0.05, 0.05] },
  orange:  { model: 'prop_am_cs_icecream_scoop_01a', rgb: [1.0, 0.45, 0.0] },
  yellow:  { model: 'le_led_diode_02_yellow', rgb: [1.0, 0.9, 0.05] },
  green:   { model: 'mint_ky35_hse1b_new_wall_green', rgb: [0.05, 0.9, 0.2] },
  cyan:    { model: 'mint_ky35_hse1b_new_wall_blue', rgb: [0.0, 0.95, 1.0] },
  blue:    { model: 'mint_ky35_hse1b_new_wall_blue', rgb: [0.08, 0.35, 1.0] },
  purple:  { model: 'prop_am_card_joh_blue_purple_01a', rgb: [0.6, 0.1, 1.0] },
  gold:    { model: 'prop_am_card_clbfut_badge_gold_01a', rgb: [1.0, 0.8, 0.15] },
  white:   { model: 'prop_am_cs_icecream_scoop_02a', rgb: [1.0, 1.0, 1.0] },
  black:   { model: 'le_screen_b_ocean_view_hotel_01', rgb: [0.02, 0.02, 0.02] },
};

export function parseColour(c, where, GtaError) {
  if (typeof c === 'string') {
    const key = c.toLowerCase().replace(/[\s_-]/g, '');
    if (Object.hasOwn(COLOURS, key)) return { rgba: COLOURS[key], name: key };
    const m = /^#?([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(c.trim());
    if (m) {
      const hex = m[1];
      const r = parseInt(hex.slice(0, 2), 16) / 255;
      const g = parseInt(hex.slice(2, 4), 16) / 255;
      const b = parseInt(hex.slice(4, 6), 16) / 255;
      const a = m[2] ? parseInt(m[2], 16) / 255 : 1.0;
      return { rgba: [r, g, b, a], name: null };
    }
    throw new GtaError(`${where}: unknown colour "${c}". Give a name (${Object.keys(COLOURS).join(', ')}), "#RRGGBB", or [r, g, b] / [r, g, b, a].`);
  }
  if (Array.isArray(c) && (c.length === 3 || c.length === 4) && c.every(Number.isFinite)) {
    const anyGt1 = c.slice(0, 3).some(x => x > 1);
    const scale = anyGt1 ? 1 / 255 : 1;
    const rgba = [c[0] * scale, c[1] * scale, c[2] * scale, c.length === 4 ? (anyGt1 && c[3] > 1 ? c[3] / 255 : c[3]) : 1.0];
    return { rgba, name: null };
  }
  throw new GtaError(`${where}: colour must be a colour name, "#RRGGBB", or [r, g, b] / [r, g, b, a], got ${JSON.stringify(c)}.`);
}

function pickSwatch(parsed) {
  if (parsed.name && SWATCH_MODELS[parsed.name]) {
    return { colorName: parsed.name, ...SWATCH_MODELS[parsed.name], exact: true };
  }
  const [r, g, b] = parsed.rgba;
  let best = null;
  let bestD = Infinity;
  for (const [k, s] of Object.entries(SWATCH_MODELS)) {
    const dr = r - s.rgb[0], dg = g - s.rgb[1], db = b - s.rgb[2];
    const d = dr * dr + dg * dg + db * db;
    if (d < bestD) { bestD = d; best = { colorName: k, ...s, exact: false }; }
  }
  return best;
}

// Swatches are source models, not measured RGB. Several labels share one model.
export function describeSwatch(parsed) {
  const { model, colorName } = pickSwatch(parsed);
  return { model, label: colorName, labels: Object.keys(SWATCH_MODELS).filter(k => SWATCH_MODELS[k].model === model) };
}

function enrichInspectValue(v, onlyNamed) {
  const tbl = loadNameTable();
  if (Array.isArray(v.shaders)) {
    for (const s of v.shaders) {
      const shKey = typeof s.hash === 'string' ? s.hash.toUpperCase() : null;
      if (!s.name && shKey && tbl.shaders[shKey]) {
        s.name = tbl.shaders[shKey];
        s.role = classifyRole(s.name);
      }
      if (Array.isArray(s.textures)) {
        for (const t of s.textures) {
          const ph = typeof t.paramHash === 'string' ? t.paramHash.toUpperCase() : null;
          if (!t.paramName && ph && tbl.params[ph]) t.paramName = tbl.params[ph];
        }
      }
      if (Array.isArray(s.params)) {
        for (const p of s.params) {
          const ph = typeof p.hash === 'string' ? p.hash.toUpperCase() : null;
          const sh = typeof p.semanticHash === 'string' ? p.semanticHash.toUpperCase() : null;
          if (!p.name && ph && tbl.params[ph]) p.name = tbl.params[ph];
          else if (!p.name && sh && tbl.params[sh]) p.name = tbl.params[sh];
        }
        if (onlyNamed) s.params = s.params.filter(p => !!p.name);
      }
    }
  }
  if (!tbl.loaded) {
    v.warnings = [...(v.warnings || []), EXTRACT_HINT];
  }
  return v;
}

function enrichChangeList(list) {
  const tbl = loadNameTable();
  if (!tbl.loaded || !Array.isArray(list)) return;
  for (const c of list) {
    if (c.shaderHash && tbl.shaders[c.shaderHash.toUpperCase()] && /^0x/i.test(String(c.shader || ''))) {
      c.shader = tbl.shaders[c.shaderHash.toUpperCase()];
    }
    if (c.paramHash && tbl.params[c.paramHash.toUpperCase()] && /^0x/i.test(String(c.param || ''))) {
      c.param = tbl.params[c.paramHash.toUpperCase()];
    }
  }
}

export function matchShaderLocal(s, sel) {
  if (sel === undefined || sel === null) return true;
  if (Array.isArray(sel)) return sel.some(x => matchShaderLocal(s, x));
  if (typeof sel === 'number') return s.index === sel;
  if (typeof sel === 'string') {
    const q = sel.trim().toLowerCase();
    if (!q || q === 'all' || q === '*') return true;
    if (q.startsWith('0x')) return String(s.hash || '').toLowerCase() === q;
    if (q === String(s.role || '').toLowerCase()) return true;
    const nm = String(s.name || '').toLowerCase();
    if (nm && (nm === q || nm.includes(q))) return true;
  }
  return false;
}

function resolveParamArg(param) {
  if (typeof param !== 'string') return param;
  const q = param.trim().toLowerCase();
  if (q.startsWith('0x')) return param;
  const tbl = loadNameTable();
  if (tbl.loaded && tbl.paramNameToHash[q]) return tbl.paramNameToHash[q];
  return param;
}

function isEntityLike(x) {
  if (!x) return false;
  if (typeof x === 'object' && (typeof x.handle === 'string' || typeof x._handle === 'string' || typeof x.pos === 'function')) return true;
  if (typeof x === 'string' && /^\d+:0x[0-9a-f]+$/i.test(x.trim())) return true;
  return false;
}

export const api = [
  {
    name: 'Entity.materials',
    sig: 'entity.materials({ params = true, textures = true, onlyNamed = false } = {})',
    returns: '{ entity, kind, drawable, shaderGroup, sharedShaderGroup, clonedInstance, shaderCount, sharedModel, perInstance, shaders: [{ index, name, hash, role, textures, params }], elapsedUs, state }',
    tags: ['material', 'materials', 'shader', 'shaders', 'glass', 'window', 'texture', 'tintOverride', 'inspect', 'colour', 'color'],
    required: ['shaderCount', 'shaders'],
    summary: 'Reads the live shaders, texture bindings (including texObj/extRef and dimensions) and decoded constant parameters of an entity from its active grmShaderGroup (either its per-instance clone via GetClonedSg @ 0x05094FA0 or its shared drawable grmShaderGroup). Shader and parameter names come from mcp/knowledge/data/material-names.json (generate with `node tools/extract-material-names.mjs`); works by 0x hash and core families even without that file. Also reports perInstance capabilities (clonedShaderGroup, canCloneShaderGroup, hasTintEffect, tintIndex, hasMaterialOverrideComponent). On peds, drawHandler+0x08 holds only the base drawable (clothing pieces live in MetaPed components).',
    example: 'const g = await spawn.model("ds_13_bglass02"); const m = await g.materials(); return m.shaders.map(s => ({ i: s.index, name: s.name, role: s.role }))',
  },
  {
    name: 'Entity.setMaterial',
    sig: 'entity.setMaterial({ shader, param, value, color, texture, tint, scope = "auto", path = "auto" })',
    returns: '{ entity, route, path, scope, scopeNote, clonedInstance, changedCount, confirmed, changes, swatchModel?, state }',
    tags: ['material', 'shader', 'glass', 'window', 'pink', 'colour', 'color', 'recolour', 'texture', 'swap', 'instance', 'tint', 'glow', 'emissive', 'setMaterial'],
    required: ['path', 'scope'],
    changes: 'clones the entity\'s grmShaderGroup per-instance (default) and changes a shader parameter or texture binding with 2-frame readback',
    summary: 'Changes a material colour, constant parameter, or texture binding on an entity and verifies it 2 frames later. ' +
      'scope: "auto" (default — clones this entity\'s own grmShaderGroup via CloneForDh @ 0x00953A00 when supported so ONLY this instance changes, falling back to "shared" otherwise), "instance" (requires per-instance clone), or "shared" (modifies the model\'s shared grmShaderGroup, affecting every instance of that model). ' +
      'shader: index, role ("glass", "emissive", "surface", "all"), preset name substring ("standard_glass_breakable", "standard_emissive_layer"), 0x hash, or array of them. ' +
      'color (or colour): colour name ("pink", "hotpink", "magenta", "red", "orange", "yellow", "green", "cyan", "blue", "purple", "gold", "white", "black"), "#RRGGBB", or [r,g,b(,a)]. Picks the route that visibly works for each shader: on emissive shaders (standard_emissive*), sets RGB constant 0x7AB0FD74 (route: "emissive_constant"); on unlit standard / standard_glass_breakable shaders (where constants do not recolour albedo), swaps DiffuseTex to a loaded solid-colour swatch prop via grmShader::SetTexture @ 0x04F66840 (route: "texture_swatch", reporting swatchModel). ' +
      'texture: { from: entityOrModelName, slot?: "DiffuseTex"|0|hash, sourceShader?, sourceSlot? } explicitly copies a texture binding from another entity or model (spawning and cleaning up a temporary source prop if a model name is given). ' +
      'param + value: sets a named or hashed constant parameter via grmShader::SetVar @ 0x04F96890. ' +
      'tint: integer palette index (per-instance SET_OBJECT_TINT_INDEX). ' +
      'Cloned shaderGroups and shared overrides are released automatically on entity.restoreMaterials(), entity deletion (~fwDrawData), client disconnect, and addon shutdown.',
    example: 'const g = await spawn.model("ds_13_bglass02"); return await g.setMaterial({ shader: "glass", color: "pink" })',
  },
  {
    name: 'Entity.restoreMaterials',
    sig: 'entity.restoreMaterials({ param } = {})',
    returns: '{ entity, restored, stale, failed, remaining, items, state }',
    tags: ['material', 'restore', 'reset', 'undo', 'shader'],
    changes: 'releases the entity\'s cloned grmShaderGroup (or restores saved shared overrides)',
    summary: 'Restores an entity\'s materials: if the entity has a per-instance cloned grmShaderGroup created by setMaterial, releases it via RemoveClonedSg (0x05238060) so the entity reverts immediately to the untouched shared model; also restores any shared-scope constant or texture overrides on its shaders. Pass { param } to restore a single parameter. Cleanup also runs automatically on client disconnect and addon shutdown.',
    example: 'await g.restoreMaterials()',
  },
  {
    name: 'materials',
    sig: 'materials.overrides()  |  materials.restoreAll()',
    returns: '{ count, clonedInstances, overrides }  |  { restored, stale, failed, remaining, items, state }',
    tags: ['material', 'materials', 'overrides', 'restore', 'reset', 'shader'],
    summary: 'Session-wide inspection and cleanup of active per-instance shaderGroup clones and shared-shader overrides. materials.overrides() lists every active clone and shared override; materials.restoreAll() releases and restores all of them immediately.',
    example: 'log(await materials.overrides()); return await materials.restoreAll()',
  },
];

export function install(ctx) {
  const { req, handleOf, GtaError, me, globals } = ctx;

  const ask = async (name, params, opts) => {
    const r = await req(name, params, opts);
    if (r && (r.state === 'unsupported' || r.state === 'failed' || r.state === 'refused' || r.state === 'timed_out' || r.ok === false)) {
      throw new GtaError(`${name}: ${r.state || 'failed'}${r.reason ? ' - ' + r.reason : ''}`);
    }
    const v = r && r.value !== undefined ? r.value : {};
    return {
      ...v,
      ok: true,
      state: r.state,
      ...(r.reason ? { reason: r.reason } : {}),
      ...(r.warnings && r.warnings.length ? { warnings: r.warnings } : {}),
    };
  };

  const withTempModel = async (modelName, fn) => {
    const p = await me.pos();
    const tmp = await globals.spawn.model(modelName, { at: [p[0] + 4, p[1], p[2] - 8], keepPrevious: true });
    let result, failure;
    try {
      await ctx.sleep(200);
      result = await fn(tmp);
    } catch (e) { failure = e; }
    // A verified binding does not guarantee we cleaned up the temporary source.
    try {
      const removed = await tmp.delete();
      if (!removed?.deleted) throw new Error(removed?.reason || 'deletion not confirmed');
    } catch (e) {
      const problem = `temporary swatch ${tmp.handle}: ${e.message}`;
      if (failure) {
        const err = new GtaError(`${failure.message}; ${problem}`);
        err.temporarySource = tmp.handle;
        throw err;
      }
      return { ...result, state: 'partial', temporarySource: tmp.handle,
        warnings: [...(result.warnings || []), problem] };
    }
    if (failure) throw failure;
    return result;
  };

  const materials = {
    async overrides() {
      const v = await ask('materials.overrides', {});
      enrichChangeList(v.overrides);
      return v;
    },
    async restoreAll() {
      const v = await ask('materials.restore', { all: true });
      enrichChangeList(v.items);
      return v;
    },
  };

  return {
    globals: { materials },
    into: {
      Entity: {
        async materials(opts = {}) {
          const tbl = loadNameTable();
          const wantOnlyNamed = !!opts.onlyNamed;
          const body = { entity: await handleOf(this) };
          if (opts.params !== undefined) body.params = !!opts.params;
          if (opts.textures !== undefined) body.textures = !!opts.textures;
          // When the full name table is loaded in JS, ask the addon for all params and filter after enriching names.
          if (wantOnlyNamed && !tbl.loaded) body.onlyNamed = true;
          const v = await ask('materials.inspect', body);
          return enrichInspectValue(v, wantOnlyNamed && tbl.loaded);
        },

        async setMaterial(spec = {}) {
          if (!spec || typeof spec !== 'object' || Array.isArray(spec)) {
            throw new GtaError('entity.setMaterial({ shader, param, value, color, texture, tint, scope, path }) expects an options object.');
          }
          const known = ['shader', 'param', 'value', 'color', 'colour', 'tint', 'texture', 'scope', 'path', 'slot'];
          const unknown = Object.keys(spec).filter(k => !known.includes(k));
          if (unknown.length) {
            throw new GtaError(`entity.setMaterial: unknown field ${unknown.map(k => `"${k}"`).join(', ')}. Allowed: ${known.join(', ')}.`);
          }
          const entHandle = await handleOf(this);

          // 1. Per-instance tint palette index
          if (spec.tint !== undefined) {
            const v = await ask('materials.set', { entity: entHandle, tint: Number(spec.tint) });
            return { ...v, route: 'native_tint_index' };
          }

          // Inspect once so full material-names.json resolution works for shader selectors & colour routing
          const inspected = await this.materials({ params: true, textures: true });
          const matchedShaders = (inspected.shaders || []).filter(s => matchShaderLocal(s, spec.shader));
          const resolvedShader = spec.shader !== undefined
            ? (matchedShaders.length ? matchedShaders.map(s => s.index) : spec.shader)
            : undefined;

          // 2. Explicit texture swap: texture: { from: entityOrModel, slot?, sourceShader?, sourceSlot? }
          if (spec.texture !== undefined) {
            const tspec = typeof spec.texture === 'string' || isEntityLike(spec.texture)
              ? { from: spec.texture }
              : spec.texture;
            if (!tspec || typeof tspec !== 'object' || !tspec.from) {
              throw new GtaError('entity.setMaterial: texture must be { from: entityOrModelName, slot?, sourceShader?, sourceSlot? }.');
            }
            const runSwap = async (srcHandle, sourceModel) => {
              const texBody = { from: srcHandle };
              if (tspec.slot !== undefined) texBody.slot = resolveParamArg(tspec.slot);
              if (tspec.sourceShader !== undefined) texBody.sourceShader = tspec.sourceShader;
              if (tspec.sourceSlot !== undefined) texBody.sourceSlot = resolveParamArg(tspec.sourceSlot);
              const body = { entity: entHandle, texture: texBody };
              if (resolvedShader !== undefined) body.shader = resolvedShader;
              if (spec.scope !== undefined) body.scope = String(spec.scope);
              if (spec.path !== undefined) body.path = String(spec.path);
              const v = await ask('materials.set', body);
              enrichChangeList(v.changes);
              return { ...v, route: 'texture_swap', ...(sourceModel ? { sourceModel } : {}) };
            };
            if (isEntityLike(tspec.from)) {
              return await runSwap(await handleOf(tspec.from), null);
            }
            if (typeof tspec.from === 'string' && tspec.from.trim()) {
              const mName = tspec.from.trim();
              return await withTempModel(mName, async tmp => await runSwap(await handleOf(tmp), mName));
            }
            throw new GtaError('entity.setMaterial: texture.from must be an entity or a model name string.');
          }

          // 3. Colour intent without explicit param: pick emissive constant vs swatch texture swap automatically
          const colRaw = spec.color !== undefined ? spec.color : spec.colour;
          const forceConstant = spec.param !== undefined || spec.path === 'constant' || spec.path === 'native';
          if (colRaw !== undefined && !forceConstant) {
            const parsed = parseColour(colRaw, 'entity.setMaterial', GtaError);
            const emissiveMatches = matchedShaders.filter(s =>
              s.role === 'emissive' || (s.params || []).some(p => String(p.hash || '').toUpperCase() === '0X7AB0FD74'));
            const texMatches = matchedShaders.filter(s =>
              !emissiveMatches.includes(s) && (s.textures || []).some(t => t.bound));

            if (emissiveMatches.length > 0) {
              const body = {
                entity: entHandle,
                shader: emissiveMatches.map(s => s.index),
                color: parsed.rgba,
              };
              if (spec.scope !== undefined) body.scope = String(spec.scope);
              if (spec.path !== undefined) body.path = String(spec.path);
              const v = await ask('materials.set', body);
              enrichChangeList(v.changes);
              return { ...v, route: 'emissive_constant' };
            }

            if (texMatches.length > 0) {
              const swatch = pickSwatch(parsed);
              return await withTempModel(swatch.model, async tmp => {
                const body = {
                  entity: entHandle,
                  shader: texMatches.map(s => s.index),
                  texture: { from: await handleOf(tmp), slot: '0xC8E8C282' },
                };
                if (spec.scope !== undefined) body.scope = String(spec.scope);
                if (spec.path !== undefined) body.path = String(spec.path);
                const v = await ask('materials.set', body);
                enrichChangeList(v.changes);
                const warnings = [...(v.warnings || [])];
                if (!swatch.exact) {
                  warnings.push(`unlit shader colour approximated using nearest swatch "${swatch.colorName}" (${swatch.model})`);
                }
                return {
                  ...v,
                  route: 'texture_swatch',
                  swatchModel: swatch.model,
                  swatchColor: swatch.colorName,
                  ...(warnings.length ? { warnings } : {}),
                };
              });
            }
          }

          // 4. Direct constant parameter write (or fallback colour constant write)
          const body = { entity: entHandle };
          if (resolvedShader !== undefined) body.shader = resolvedShader;
          if (spec.param !== undefined) body.param = resolveParamArg(spec.param);
          if (spec.value !== undefined) body.value = spec.value;
          if (spec.scope !== undefined) body.scope = String(spec.scope);
          if (spec.path !== undefined && spec.path !== 'constant') body.path = String(spec.path);
          if (spec.slot !== undefined) body.slot = Number(spec.slot);
          if (colRaw !== undefined) body.color = parseColour(colRaw, 'entity.setMaterial', GtaError).rgba;
          const v = await ask('materials.set', body);
          enrichChangeList(v.changes);
          return { ...v, route: v.path === 'native_ecs_override' ? 'native_ecs_override' : 'constant_param' };
        },

        async restoreMaterials(opts = {}) {
          const body = { entity: await handleOf(this) };
          if (opts && opts.param !== undefined) body.param = resolveParamArg(opts.param);
          const v = await ask('materials.restore', body);
          enrichChangeList(v.items);
          return v;
        },
      },
    },
  };
}

export const checks = [
  {
    name: 'materials inspect decodes glass vs surface shaders, textures and parameters',
    changes: true,
    in: ['sim'],
    code: 'const g = await spawn.model("ds_13_bglass02"); const m = await g.materials(); const glass = m.shaders.find(s => s.role === "glass"); const surf = m.shaders.find(s => s.role === "surface"); const tintP = glass && glass.params.find(p => p.name === "tintOverride"); const diffT = glass && glass.textures.find(t => t.paramName === "DiffuseTex"); await g.delete(); log(m.shaderCount, glass && glass.name, tintP && tintP.value, diffT && diffT.texObj); return m.state === "verified" && m.shaderCount === 2 && m.perInstance.canCloneShaderGroup === true && !!glass && !!surf && glass.name === "standard_glass_breakable" && !!tintP && tintP.decoded === true && tintP.value.length === 4 && !!diffT && !!diffT.texObj',
  },
  {
    name: 'materials set clones per-instance by default so a second building piece stays untouched and restores cleanly',
    changes: true,
    in: ['sim'],
    code: 'const p = await me.pos(); const g1 = await spawn.model("ds_13_bglass02", { at: [p[0] + 4, p[1], p[2]] }); const g2 = await spawn.model("ds_13_bglass02", { at: [p[0] + 8, p[1], p[2]] }); const before1 = (await g1.materials()).shaders.find(s => s.role === "glass").textures[0].texObj; const before2 = (await g2.materials()).shaders.find(s => s.role === "glass").textures[0].texObj; const set = await g1.setMaterial({ shader: "glass", color: "pink" }); const m1 = await g1.materials(); const m2 = await g2.materials(); const after1 = m1.shaders.find(s => s.role === "glass").textures[0].texObj; const after2 = m2.shaders.find(s => s.role === "glass").textures[0].texObj; const ov1 = await materials.overrides(); const rst = await g1.restoreMaterials(); const m1Rst = await g1.materials(); const rstTex1 = m1Rst.shaders.find(s => s.role === "glass").textures[0].texObj; const ov2 = await materials.overrides(); await g1.delete(); await g2.delete(); log(set.route, set.scope, set.swatchModel, before1, after1, after2, rstTex1); return set.state === "verified" && set.route === "texture_swatch" && set.scope === "per_instance" && set.confirmed === 1 && m1.clonedInstance === true && m2.clonedInstance === false && after1 !== before1 && after2 === before2 && ov1.clonedInstances === 1 && rst.restored === 1 && m1Rst.clonedInstance === false && rstTex1 === before1 && ov2.count === 0',
  },
  {
    name: 'materials set supports explicit shared scope and explicit texture swap between entities',
    changes: true,
    in: ['sim'],
    code: 'const p = await me.pos(); const g1 = await spawn.model("ds_13_bglass02", { at: [p[0] + 4, p[1], p[2]] }); const g2 = await spawn.model("ds_13_bglass02", { at: [p[0] + 8, p[1], p[2]] }); const sw = await spawn.model("prop_am_coke_flamingo_01a", { at: [p[0] + 12, p[1], p[2]] }); const swTex = (await sw.materials()).shaders[0].textures[0].texObj; const sh = await g1.setMaterial({ shader: "glass", param: "Bumpiness", value: 3.5, scope: "shared" }); const g2Bump = (await g2.materials()).shaders.find(s => s.role === "glass").params.find(x => x.name === "Bumpiness").value; const rstSh = await g1.restoreMaterials(); const tx = await g1.setMaterial({ shader: "glass", texture: { from: sw, slot: "DiffuseTex" }, scope: "instance" }); const g1Tex = (await g1.materials()).shaders.find(s => s.role === "glass").textures[0].texObj; const g2Tex = (await g2.materials()).shaders.find(s => s.role === "glass").textures[0].texObj; const rstTx = await materials.restoreAll(); await g1.delete(); await g2.delete(); await sw.delete(); log(sh.scope, g2Bump, tx.route, g1Tex === swTex, g2Tex !== swTex); return sh.state === "verified" && sh.scope === "model_shared" && Math.abs(g2Bump - 3.5) < 0.01 && rstSh.restored === 1 && tx.state === "verified" && tx.route === "texture_swap" && tx.scope === "per_instance" && g1Tex === swTex && g2Tex !== swTex && rstTx.restored === 1',
  },
  {
    name: 'materials set supports per-instance tint palette and float parameter edits',
    changes: true,
    in: ['sim'],
    code: 'const g = await spawn.model("ds_13_bglass02"); const t = await g.setMaterial({ tint: 3 }); const f = await g.setMaterial({ shader: "glass", param: "Bumpiness", value: 2.5 }); const m = await g.materials(); const bp = m.shaders.find(s => s.role === "glass").params.find(p => p.name === "Bumpiness"); const rst = await materials.restoreAll(); await g.delete(); log(t.scope, t.after, f.scope, bp.value, rst.restored); return t.state === "verified" && t.scope === "per_instance" && t.after === 3 && f.state === "verified" && f.scope === "per_instance" && Math.abs(bp.value - 2.5) < 0.01 && rst.restored === 1',
  },
  {
    name: 'materials inspect works on vehicles and peds',
    changes: true,
    in: ['sim'],
    code: 'const car = await spawn.vehicle("emerus", { inside: false }); const vm = await car.materials(); const pm = await me.materials(); await car.delete(); log(vm.shaders.map(s => s.name), pm.shaders.map(s => s.name)); return vm.state === "verified" && vm.shaders.some(s => s.role === "glass") && pm.state === "verified" && pm.shaderCount >= 1',
  },
  {
    name: 'materials set targets 0x7AB0FD74 emissive colour and emissiveMultiplier on emissive shaders',
    changes: true,
    in: ['sim'],
    code: 'const n = await spawn.model("prop_am_sign_neon_bar_01a"); const c = await n.setMaterial({ shader: "emissive", color: "hotpink" }); const b = await n.setMaterial({ shader: "emissive", param: "emissiveMultiplier", value: 0 }); const m = await n.materials(); const es = m.shaders.find(s => s.role === "emissive"); const colP = es.params.find(p => p.hash === "0x7AB0FD74"); const multP = es.params.find(p => p.name === "emissiveMultiplier"); const rst = await n.restoreMaterials(); await n.delete(); log(c.route, c.scope, c.changes[0].paramHash, colP.value, multP.value, rst.restored); return c.state === "verified" && c.route === "emissive_constant" && c.scope === "per_instance" && c.changes[0].paramHash === "0x7AB0FD74" && Math.abs(colP.value[0] - 1.0) < 0.01 && Math.abs(colP.value[2] - 0.58) < 0.01 && b.state === "verified" && multP.value === 0 && rst.restored === 1',
  },
  {
    name: 'game: inspect live materials across glass building piece, vehicle and ped',
    changes: true,
    in: ['game'],
    code: 'const p = await me.pos(); const h = await me.heading(); const rad = h * Math.PI / 180; const at = [p[0] - Math.sin(rad) * 8, p[1] + Math.cos(rad) * 8, p[2] - 0.5]; const g = await spawn.model("ds_13_bglass02", { at }); await g.freeze(true); const car = await spawn.vehicle("emerus", { inside: false, keepPrevious: true, at: [at[0] + 6, at[1], at[2]] }); await car.freeze(true); const gm = await g.materials({ onlyNamed: true }); const vm = await car.materials({ onlyNamed: true }); const pm = await me.materials({ onlyNamed: true }); log(JSON.stringify({ glass: gm.shaders.map(s => [s.name, s.role, s.paramCount]), veh: vm.shaders.map(s => [s.name, s.role, s.paramCount]), ped: pm.shaders.map(s => [s.name, s.role, s.paramCount]), us: [gm.elapsedUs, vm.elapsedUs, pm.elapsedUs] })); await g.delete(); await car.delete(); return gm.state === "verified" && gm.shaders.some(s => s.role === "glass") && vm.state === "verified" && pm.state === "verified"',
  },
  {
    name: 'game: turn glass windows pink per-instance beside an untouched copy and restore',
    changes: true,
    in: ['game'],
    code: 'const p = await me.pos(); const h = await me.heading(); const rad = h * Math.PI / 180; const fx = -Math.sin(rad), fy = Math.cos(rad); const rx = Math.cos(rad), ry = Math.sin(rad); const at1 = [p[0] + fx * 10 - rx * 2.5, p[1] + fy * 10 - ry * 2.5, p[2] - 0.5]; const at2 = [p[0] + fx * 10 + rx * 2.5, p[1] + fy * 10 + ry * 2.5, p[2] - 0.5]; const g1 = await spawn.model("ds_13_bglass02", { at: at1 }); const g2 = await spawn.model("ds_13_bglass02", { at: at2 }); await g1.freeze(true); await g2.freeze(true); const b2 = (await g2.materials()).shaders.find(s => s.role === "glass").textures[0].texObj; const set = await g1.setMaterial({ shader: "glass", color: "pink" }); const a2 = (await g2.materials()).shaders.find(s => s.role === "glass").textures[0].texObj; const rst = await g1.restoreMaterials(); await g1.delete(); await g2.delete(); log(JSON.stringify({ set: { state: set.state, route: set.route, scope: set.scope, confirmed: set.confirmed, swatchModel: set.swatchModel }, untouched: b2 === a2, rst: { state: rst.state, restored: rst.restored } })); return set.state === "verified" && set.confirmed >= 1 && set.scope === "per_instance" && b2 === a2 && rst.state === "verified" && rst.restored >= 1',
  },
];
