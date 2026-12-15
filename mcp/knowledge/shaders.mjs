// The shaders of a GTA VI model, read from the model's decoded resource (what `vicerpf extract` writes for a .zdr,
// .zft or .zdd). vicerpf converts models to glTF but writes neither shader names nor parameters, and its `refs`
// lists textures by slot at about 4 s a model; this reads the parameter blocks directly, at well under a
// millisecond a model.
//
// Each shader's parameters are one block: a byte 1, the number of texture slots t, two zero bytes, the number of
// all parameters n, three bytes; then n entries of 8 bytes, a parameter's name hash (joaat) and a word that for the
// t texture slots is the slot's index times 4 and for the other parameters starts with the type byte 3 (a
// constant). This layout was found in the files themselves: in every block found, the texture words count 0, 4, 8
// ... in order and the names include the joaat of names vicerpf's `refs` gives the same slots (DiffuseTex, BumpTex,
// SpecularTex). The shader's own name is not identified in the block, so a shader is told by its parameter names.

// Parameter names whose joaat is known: from GTA's shader conventions, kept only where the hash occurs in GTA VI's
// models (tools/extract-assets.mjs counts each one it sees). A hash without a name stays a hash.
const PARAM_NAMES = ('DiffuseTex BumpTex SpecularTex EmissiveTex DetailTex DirtTex TintPaletteTex EnvironmentTex DiffuseTex2 BumpTex2 ' +
  'SpecularTex2 DistanceMapTex PlateBgTex FontTex DamageTex NormalTex HeightTex WaveTex FlowTex FoamTex ' +
  'emissiveMultiplier TintPaletteSelector bumpiness specularIntensityMult specularFalloffMult specularFresnel ' +
  'dirtLevelMod dirtColor envEffScale envEffThickness envEffTexTileUV detailSettings wetnessMultiplier ' +
  'globalAnimUV0 globalAnimUV1 HardAlphaBlend AlphaTest alphaTestValue UVScrollSpeed matDiffuseColor ' +
  'parallaxSelfShadowAmount heightScale heightBias reflectivePower FresnelScale RefractionIndex ' +
  'tintPaletteSelector paletteSelector windGlobalParams umGlobalParams').split(' ');
let names = null;
export function paramNames(joaat) {
  if (names) return names;
  names = new Map();
  for (const n of PARAM_NAMES) names.set(joaat(n) >>> 0, n);
  return names;
}

// The parameter blocks of one model: [{ textures: [hash...], params: [hash...] }].
export function shaderBlocks(buf) {
  const out = [];
  const len = buf.length - 8;
  for (let i = 0; i < len; i += 4) {
    if (buf[i] !== 1 || buf[i + 2] !== 0 || buf[i + 3] !== 0) continue;
    const t = buf[i + 1], n = buf[i + 4];
    if (t < 1 || t > 24 || n < t || i + 8 + n * 8 > buf.length) continue;
    let ok = true;
    for (let k = 0; k < t && ok; k++) ok = buf.readUInt32LE(i + 8 + k * 8 + 4) === k * 4;
    if (!ok) continue;
    for (let k = t; k < n && ok; k++) ok = buf[i + 8 + k * 8 + 4] === 3;
    if (!ok) continue;
    const textures = [], params = [];
    for (let k = 0; k < n; k++) (k < t ? textures : params).push(buf.readUInt32LE(i + 8 + k * 8));
    out.push({ textures, params });
    i += 8 + n * 8 - 4;
  }
  return out;
}
