// Extracts GTA VI shader preset names (from common.rpf/shaders/sga_spsdb/presets.spsdb) and standard RAGE shader
// parameter names into mcp/knowledge/data/material-names.json (git-ignored, generated per machine).
//
// Usage (from repo root):
//   node tools/data/extract-material-names.mjs [--game-files <dir>] [--spsdb <presets.spsdb>] [--out <file>]
//
// Reads "gameFiles" from auteur.local.json (or $GTA6_DIR) when --game-files is not passed.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
// The same game folder and the same (newest) vicerpf that pictures of your own use, the launcher's settings included.
const { GAME = null, VICERPF = null } = await import('../vicerpf-client.mjs').catch(() => ({}));

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

function joaat(s) {
  let h = 0;
  const low = s.toLowerCase();
  for (let i = 0; i < low.length; i++) {
    h = (h + low.charCodeAt(i)) >>> 0;
    h = (h + (h << 10)) >>> 0;
    h = (h ^ (h >>> 6)) >>> 0;
  }
  h = (h + (h << 3)) >>> 0;
  h = (h ^ (h >>> 11)) >>> 0;
  h = (h + (h << 15)) >>> 0;
  return h >>> 0;
}
const hex32 = h => '0x' + (h >>> 0).toString(16).toUpperCase().padStart(8, '0');

function argOf(flag) {
  const i = process.argv.indexOf(flag);
  return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : null;
}

function findVicerpf() {
  const base = path.join(root, 'tools', 'ext', 'vicerpf');
  if (!fs.existsSync(base)) return null;
  const walk = dir => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { const r = walk(p); if (r) return r; }
      else if (e.name.toLowerCase() === 'vicerpf.exe') return p;
    }
    return null;
  };
  return walk(base);
}

function findGameFiles() {
  const cli = argOf('--game-files');
  if (cli) return cli;
  if (process.env.GTA6_DIR) return process.env.GTA6_DIR;
  const localPath = path.join(root, 'auteur.local.json');
  if (fs.existsSync(localPath)) {
    try {
      const j = JSON.parse(fs.readFileSync(localPath, 'utf8'));
      if (j.gameFiles) return j.gameFiles;
    } catch {}
  }
  return GAME;
}

function findFileRecursive(dir, targetName) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) { const r = findFileRecursive(p, targetName); if (r) return r; }
    else if (e.name.toLowerCase() === targetName) return p;
  }
  return null;
}

function extractSpsdb() {
  const cli = argOf('--spsdb');
  if (cli && fs.existsSync(cli)) return { spsdbPath: cli, cleanup: null };

  const gameFiles = findGameFiles();
  if (!gameFiles) throw new Error('Game files directory not found. Pass --game-files <dir> or set gameFiles in auteur.local.json.');
  const commonRpf = path.join(gameFiles, 'common.rpf');
  if (!fs.existsSync(commonRpf)) throw new Error(`common.rpf not found under ${gameFiles}`);
  const vicerpf = VICERPF && fs.existsSync(VICERPF) ? VICERPF : findVicerpf();
  if (!vicerpf) throw new Error('vicerpf.exe not found: unpack its Windows release (github.com/0x000NULL/vicerpf) into tools/ext/vicerpf/.');

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'auteur-matnames-'));
  execFileSync(vicerpf, ['extract', '-p', '*presets.spsdb', '-o', tmp, commonRpf], { stdio: 'pipe' });
  const found = findFileRecursive(tmp, 'presets.spsdb');
  if (!found) {
    fs.rmSync(tmp, { recursive: true, force: true });
    throw new Error('vicerpf did not produce presets.spsdb from common.rpf.');
  }
  return { spsdbPath: found, cleanup: () => fs.rmSync(tmp, { recursive: true, force: true }) };
}

function parseSpsdb(buf) {
  const magic = buf.subarray(0, 4).toString('ascii');
  const count = buf.readUInt32LE(4);
  let off = 8;
  const shaders = {};
  for (let i = 0; i < count && off < buf.length; i++) {
    const l1 = buf[off++];
    const s1 = buf.subarray(off, off + l1).toString('ascii').replace(/\0+$/, '');
    off += l1;
    const l2 = buf[off++];
    const s2 = buf.subarray(off, off + l2).toString('ascii').replace(/\0+$/, '');
    off += l2 + 1;
    const base = s1.split('/').pop().replace(/\.sps$/i, '');
    for (const cand of [base, s2]) {
      if (!cand) continue;
      const k = hex32(joaat(cand));
      if (!shaders[k]) shaders[k] = cand;
    }
  }
  return { magic, presetCount: count, shaders };
}

// Well-known RAGE / GTA VI shader parameter names (textures & constants)
const PARAM_NAMES = [
  'DiffuseTex', 'BumpTex', 'SpecularTex', 'EmissiveTex', 'DetailTex', 'DirtTex',
  'TintPaletteTex', 'EnvironmentTex', 'DiffuseTex2', 'BumpTex2', 'SpecularTex2',
  'DistanceMapTex', 'PlateBgTex', 'FontTex', 'DamageTex', 'NormalTex', 'HeightTex',
  'WaveTex', 'FlowTex', 'FoamTex', 'AlphaTex', 'MaskTex', 'RoughnessTex', 'MetallicTex',
  'OpacityTex', 'ReflectionTex', 'CubeMapTex', 'ShadowTex', 'BlendTex', 'OverlayTex',
  'tintOverride', 'tintPaletteSelector', 'TintPaletteSelector', 'paletteSelector',
  'SpecularColor', 'Bumpiness', 'bumpiness', 'fresnel', 'Fresnel', 'FresnelScale',
  'ShadowAlpha', 'blendSoftness', 'ControlFilter',
  'emissiveMultiplier', 'EmissiveMultiplier', 'EmissiveColor', 'emissiveColor',
  'matDiffuseColor', 'matDiffuseColor2', 'matSpecularColor', 'matEmissiveColor',
  'matMaterialColorScale', 'DiffuseColor', 'diffuseColor', 'TintColor', 'tintColor',
  'GlassColor', 'GlassTint', 'BaseColor', 'AlbedoColor',
  'specularIntensityMult', 'specularFalloffMult', 'specularFresnel',
  'dirtLevelMod', 'dirtColor', 'envEffScale', 'envEffThickness', 'envEffTexTileUV',
  'detailSettings', 'wetnessMultiplier', 'globalAnimUV0', 'globalAnimUV1',
  'HardAlphaBlend', 'AlphaTest', 'alphaTestValue', 'UVScrollSpeed',
  'parallaxSelfShadowAmount', 'heightScale', 'heightBias', 'reflectivePower',
  'RefractionIndex', 'windGlobalParams', 'umGlobalParams',
];

const { spsdbPath, cleanup } = extractSpsdb();
try {
  const { magic, presetCount, shaders } = parseSpsdb(fs.readFileSync(spsdbPath));
  const params = {};
  for (const p of PARAM_NAMES) {
    const k = hex32(joaat(p));
    if (!params[k]) params[k] = p;
  }
  const outPath = argOf('--out') || path.join(root, 'mcp', 'knowledge', 'data', 'material-names.json');
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const payload = {
    source: 'common.rpf/shaders/sga_spsdb/presets.spsdb',
    magic,
    presetCount,
    shaderCount: Object.keys(shaders).length,
    paramCount: Object.keys(params).length,
    shaders,
    params,
  };
  fs.writeFileSync(outPath, JSON.stringify(payload, null, 2) + '\n', 'utf8');
  console.log(`Wrote ${path.relative(root, outPath)}: ${payload.shaderCount} shaders, ${payload.paramCount} params (from ${presetCount} presets)`);
} finally {
  if (cleanup) cleanup();
}
