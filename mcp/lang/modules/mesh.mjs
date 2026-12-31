// Shapes of one's own in the game: a model file (OBJ, GLB) or plain vertices, with its own picture or colour, as a prop
// that is spawned like any other.
//
// How it works. A prop model lies in the game's archive in two or three pieces, which the game reads when the prop is
// first wanted. ViceHook can hand it other bytes for those reads. So a prop nobody has used yet is the donor: its
// vertices and triangles are written over with the wanted shape, every buffer staying where it is (../mesh-pack.mjs), and
// those bytes stand in for the pieces. The donor's textures get the wanted picture, a flat bump map and an even gloss the same
// way (see pictures.mjs). No game file is changed, and nothing is left once the addon unloads.
import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { bytesFor, groups, readModel, writeModel } from '../mesh-pack.mjs';
import { folderOf, nameOf, pieces, readPicture } from './pictures.mjs';
import { oneOrAll } from '../given.mjs';

const exec = promisify(execFile);
const DIR = path.join(os.tmpdir(), 'auteur-meshes');
const PROPS = 'levels.rpf/levels/americas/props/';
// Props of one plain material (no second layer of dirt, no light of its own) with textures nothing else nearby shows: the archive, how many triangles and vertices their most detailed
// level has room for, and their textures (store, name, size). Most triangles first.
const DONORS = [
  { model: 'prefab_am_airport_metmov_cables_05', archive: 'industrial/am_airport.rpf', triangles: 38762, vertices: 31911, base: { store: 'ttdb_maps_3_7.ttpf', key: '9fa5367d4f190f3b', size: '1024x1024' }, shine: { store: 'ttdb_maps_6_7.ttpf', key: 'ed79a951de706c6e', size: '1024x1024' }, bump: { store: 'ttdb_maps_1_7.ttpf', key: 'a6477b03219bebf9', size: '1024x1024' } },
  { model: 'mint_metal_round_sculpture_01', archive: 'interiors/modular_structures.rpf', triangles: 28796, vertices: 15206, base: { store: 'ttdb_interiors_3_3.ttpf', key: 'c2a86cecddff37bf', size: '1024x1024' }, shine: { store: 'ttdb_interiors_3_3.ttpf', key: '5fd4be3381c7287f', size: '1024x1024' }, bump: { store: 'ttdb_interiors_1_3.ttpf', key: '4f6bd3742cc39e45', size: '1024x1024' } },
  { model: 'ky41_fen1b_shasa_supports_01a', archive: 'interiors/modular_structures.rpf', triangles: 19472, vertices: 20160, base: { store: 'ttdb_props_2_3.ttpf', key: 'acc49df39055c6ae', size: '512x1024' }, shine: { store: 'ttdb_props_3_3.ttpf', key: '1f23f21ec369ce9b', size: '512x1024' }, bump: { store: 'ttdb_props_3_3.ttpf', key: 'c4ec000561fb7b37', size: '512x1024' } },
  { model: 'gmt_construction_belt_01a', archive: 'commercial/am_shop_clothing.rpf', triangles: 12963, vertices: 9308, base: { store: 'ttdb_props_2_3.ttpf', key: 'a07f9132df6f6d2a', size: '1024x1024' }, shine: { store: 'ttdb_props_1_3.ttpf', key: '75aeaf73fd509dd1', size: '1024x1024' }, bump: { store: 'ttdb_props_0_3.ttpf', key: 'b484fd0f4d5cd07c', size: '1024x1024' } },
  { model: 'mint_rack_tyre_rim_01a', archive: 'interiors/modular_dressing.rpf', triangles: 10656, vertices: 12374, base: { store: 'ttdb_interiors_1_3.ttpf', key: '375db60dfc80d721', size: '1024x1024' }, shine: { store: 'ttdb_interiors_3_3.ttpf', key: 'ae86a45824122f4b', size: '1024x1024' }, bump: { store: 'ttdb_interiors_1_3.ttpf', key: 'e015b2ba43972041', size: '1024x1024' } },
  { model: 'prop_am_shark_jaw_01a', archive: 'furniture/am_ornaments.rpf', triangles: 9638, vertices: 6547, base: { store: 'ttdb_props_3_3.ttpf', key: '6ddeab87b61d13b3', size: '512x512' }, shine: { store: 'ttdb_props_1_3.ttpf', key: 'e9c46583df4887d5', size: '512x512' }, bump: { store: 'ttdb_props_0_3.ttpf', key: '6aaffe85c7b967b0', size: '512x512' } },
  { model: 'mint_mat_bathroom_large_01b', archive: 'furniture/am_furniture_bathroom.rpf', triangles: 9217, vertices: 5219, base: { store: 'ttdb_interiors_3_3.ttpf', key: '4800ed0e1c42b703', size: '1024x1024' }, shine: { store: 'ttdb_interiors_0_3.ttpf', key: '7ef80157f3d1c33c', size: '1024x1024' }, bump: { store: 'ttdb_interiors_1_3.ttpf', key: '0073a62c620e0769', size: '1024x1024' } },
  { model: 'prop_am_tank_diving_old_01a', archive: 'commercial/am_shop_fishing.rpf', triangles: 8998, vertices: 8369, base: { store: 'ttdb_props_2_3.ttpf', key: '8f8a78efa30f1c36', size: '1024x512' }, shine: { store: 'ttdb_props_1_3.ttpf', key: '4c445d05c78610c5', size: '1024x512' }, bump: { store: 'ttdb_props_0_3.ttpf', key: '37cc7cbcda4bd724', size: '1024x512' } },
  { model: 'mint_light_ring_01b', archive: 'lighting/am_lights_int_ceiling.rpf', triangles: 6600, vertices: 6106, base: { store: 'ttdb_interiors_0_3.ttpf', key: '690f60f07c222bf8', size: '1024x512' }, shine: { store: 'ttdb_interiors_3_3.ttpf', key: 'e1cb788c9e87df37', size: '1024x512' }, bump: { store: 'ttdb_interiors_1_3.ttpf', key: 'df26c79d23f02259', size: '1024x512' } },
  { model: 'mint_server_cabinet_02a', archive: 'electronics/am_electronics.rpf', triangles: 4936, vertices: 5698, base: { store: 'ttdb_props_2_3.ttpf', key: 'f80ca24d4026837e', size: '1024x1024' }, shine: { store: 'ttdb_props_3_3.ttpf', key: '260acca2d5d384af', size: '1024x1024' }, bump: { store: 'ttdb_props_0_3.ttpf', key: 'ef38114ba70a4380', size: '1024x1024' } },
  { model: 'gmt_acc_mask_tactical_dn15b_clt_1a', archive: 'commercial/am_shop_clothing.rpf', triangles: 4644, vertices: 3322, base: { store: 'ttdb_props_2_3.ttpf', key: 'e5e3dd9d7ced14e6', size: '1024x1024' }, shine: { store: 'ttdb_props_1_3.ttpf', key: '6ab87befa7680ae5', size: '1024x1024' }, bump: { store: 'ttdb_props_3_3.ttpf', key: '28f81162a3786d2b', size: '1024x1024' } },
  { model: 'mint_rug_roll_01a', archive: 'furniture/am_furniture_lounge.rpf', triangles: 1716, vertices: 1089, base: { store: 'ttdb_props_2_3.ttpf', key: '52bb5dd5d67c71f2', size: '1024x1024' }, shine: { store: 'ttdb_props_2_3.ttpf', key: '791be2a7fa00e126', size: '1024x1024' }, bump: { store: 'ttdb_props_1_3.ttpf', key: '58564569ff5cd83d', size: '1024x1024' } },
  { model: 'mint_table_side_02a', archive: 'furniture/am_tables.rpf', triangles: 1536, vertices: 1094, base: { store: 'ttdb_props_2_3.ttpf', key: '74bb08b8c829c166', size: '1024x1024' }, shine: { store: 'ttdb_props_2_3.ttpf', key: 'd0ae4054ba615e86', size: '1024x1024' }, bump: { store: 'ttdb_weapons.ttpf', key: '984614f3ca6c6fd5', size: '4x4' } },
  { model: 'mint_wallart_waves_01a', archive: 'furniture/am_artwork.rpf', triangles: 1431, vertices: 1152, base: { store: 'ttdb_props_0_3.ttpf', key: 'd46008fbb3233910', size: '1024x1024' }, shine: { store: 'ttdb_props_1_3.ttpf', key: '47c9a425cebd6441', size: '1024x1024' }, bump: { store: 'ttdb_weapons.ttpf', key: '984614f3ca6c6fd5', size: '4x4' } },
  { model: 'gmt_rail_stand_low_02a_brass', archive: 'commercial/am_shop_clothing.rpf', triangles: 984, vertices: 1074, base: { store: 'ttdb_maps_1_7.ttpf', key: '096a26b3d065f469', size: '1024x1024' }, shine: { store: 'ttdb_maps_3_7.ttpf', key: 'c7cefbbc7b757f3b', size: '1024x1024' }, bump: { store: 'ttdb_maps_4_7.ttpf', key: 'ab379ebc64ecf4ec', size: '1024x1024' } },
  { model: 'mint_flyers_mazebank_01a', archive: 'commercial/am_bank.rpf', triangles: 965, vertices: 900, base: { store: 'ttdb_props_2_3.ttpf', key: 'fbb2f07c6abf6ce2', size: '256x256' }, shine: { store: 'ttdb_props_2_3.ttpf', key: 'af6fdf55551a07e6', size: '256x256' }, bump: { store: 'ttdb_props_0_3.ttpf', key: '6928658979988420', size: '256x256' } },
  { model: 'mint_laun_counter_top', archive: 'interiors/modular_dressing.rpf', triangles: 890, vertices: 1393, base: { store: 'ttdb_interiors_0_3.ttpf', key: 'a462be217e2f4948', size: '1024x1024' }, shine: { store: 'ttdb_interiors_1_3.ttpf', key: 'fa5d60089d55fd39', size: '1024x1024' }, bump: { store: 'ttdb_interiors_0_3.ttpf', key: '0381b46b3bcac1d0', size: '1024x1024' } },
  { model: 'mint_logo_cutback_02a', archive: 'interiors/modular_branding_props.rpf', triangles: 856, vertices: 676, base: { store: 'ttdb_props_0_3.ttpf', key: 'c3b2f3bb853e5248', size: '1024x512' }, shine: { store: 'ttdb_props_1_3.ttpf', key: '52a9c4833cc97929', size: '1024x512' }, bump: { store: 'ttdb_props_3_3.ttpf', key: '37edafc9906a3e8f', size: '1024x512' } },
  { model: 'mint_table_side_stump_04a', archive: 'furniture/am_tables.rpf', triangles: 736, vertices: 557, base: { store: 'ttdb_props_1_3.ttpf', key: '5d35ae13b6a572f5', size: '512x512' }, shine: { store: 'ttdb_props_0_3.ttpf', key: '53821a3391c54e08', size: '512x512' }, bump: { store: 'ttdb_props_1_3.ttpf', key: 'e0fbea39c649dded', size: '512x512' } },
  { model: 'mint_rug_runner_shop_05a', archive: 'commercial/am_shop_fixings.rpf', triangles: 731, vertices: 483, base: { store: 'ttdb_interiors_3_3.ttpf', key: '5962643594fd40cb', size: '1024x1024' }, shine: { store: 'ttdb_interiors_2_3.ttpf', key: '7e589a259cdc8dd2', size: '1024x1024' }, bump: { store: 'ttdb_interiors_3_3.ttpf', key: '5563f50a3495e85f', size: '1024x1024' } },
  { model: 'mint_wall_wood_plaque_sign_07a', archive: 'interiors/modular_branding_props.rpf', triangles: 712, vertices: 493, base: { store: 'ttdb_props_1_3.ttpf', key: '03a58a851fe83979', size: '1024x1024' }, shine: { store: 'ttdb_props_1_3.ttpf', key: '24049626ba5b7919', size: '1024x1024' }, bump: { store: 'ttdb_props_3_3.ttpf', key: '7a7e6e92f3823a07', size: '1024x1024' } },
  { model: 'prop_am_art_browser_01a', archive: 'furniture/am_artwork.rpf', triangles: 552, vertices: 1168, base: { store: 'ttdb_props_0_3.ttpf', key: '924df4cd549504fc', size: '1024x1024' }, shine: { store: 'ttdb_props_3_3.ttpf', key: 'c724f49cd6723227', size: '256x256' }, bump: { store: 'ttdb_props_1_3.ttpf', key: 'ccdeab2acb2d520d', size: '256x256' } },
];

export const api = [
  { name: 'mesh.spawn', sig: 'mesh.spawn(source, { at, heading = 0, pitch, roll, rot, picture: any, heightM | sizeM | scale, up, gloss = 0.3, collision = false, name } = {})',
    returns: '{ entity: Entity, model, triangles, sizeM: [w, l, h], simplifiedFrom?, picture, seenToM, state, reason? }', changes: 'spawns one prop with a shape of its own', required: ['state', 'model'],
    tags: ['custom model', 'own model', '3d model', 'mesh', 'obj', 'glb', 'gltf', 'blender', 'import a model', 'custom shape', 'new object', 'new prop', 'statue', 'sculpture', 'geometry', 'vertices', 'generate an object', 'procedural', 'logo in 3d', 'build a shape'],
    summary: 'Put a 3D shape of your own in the world: an OBJ or GLB file (Blender, a generator), or { vertices: [[x, y, z]], triangles: [[a, b, c]], uvs?, normals? } computed in the script (metres; there up is "z", in files "y"). picture is what covers it: a file, a colour or words as in entity.setPicture; without one a GLB\'s own base texture, else light grey. Its middle stands at at, its lowest point on the height of at; pitch, roll or rot tilt it about that point (entity.turn). heightM, sizeM (the longest side) or scale sets the size. Up to about 38,000 triangles (the first big shape; the next ones 28,000 and 19,000, later ones 4,600 to 13,000), more are simplified (simplifiedFrom says). A shape takes 1 to 3 s the first time; the same again is instant and can stand anywhere any number of times: spawn.model(model). It is drawn, lit and casts shadows, and is seen from as far as its size asks for (seenToM; copies made with spawn.model only from 30 to 60 m). It stays in the picture while any part of it is in view (a copy made with spawn.model goes by the small box of the donor: make copies with mesh.spawn, or give them one with entity.viewBox). People and cars pass through it (attach it to a frozen game prop for something solid). 22 different shapes for each run of the game; the same shape in another picture costs none. Needs vicerpf 0.8 or newer in tools/ext/vicerpf and the game\'s files.',
    example: 'const p = await me.pos(), v = [[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0], [0, 0, 1.6]]; return await mesh.spawn({ vertices: v, triangles: [[0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4], [0, 2, 1], [0, 3, 2]] }, { at: [p[0] + 4, p[1], p[2] - 1], picture: "#D4AF37" })' },
  { name: 'mesh.load', sig: 'mesh.load(source, { picture: any, heightM | sizeM | scale, up, gloss: number } = {})', returns: '{ model, triangles, sizeM, simplifiedFrom?, reused, state }', required: ['model'],
    tags: ['custom model', 'mesh', 'preload', 'prepare a model', 'obj', 'glb'],
    summary: 'Prepare a shape without placing it. model is the prop name that now looks like it: use it with spawn.model, prefab.build and everything else that takes a model name.',
    example: 'const m = await mesh.load({ vertices: [[0, 0, 0], [1, 0, 0], [0, 0, 1]], triangles: [[0, 1, 2], [0, 2, 1]] }, { picture: "red" }); return m.model' },
  { name: 'mesh.list', sig: 'mesh.list()  |  mesh.free(model?)', returns: 'list: { shapes: [{ model, reads, ageS }], free: [{ model, triangles }] }; free: { removed }',
    tags: ['mesh', 'custom models', 'loaded', 'free', 'clean up'], summary: 'The shapes loaded now and the donors left. mesh.free() forgets the shapes; the game keeps a model it has shown in memory, so a freed donor takes a new shape only after the game was restarted.', example: 'return await mesh.list()' },
];

// ---- Reading a shape -------------------------------------------------------------------------------------------------
// Every reader gives { p: [[x, y, z]], n: [[..]] | null, t: [[u, v]] | null, f: [[a, b, c]], image? } with y up.
export function readObj(text) {
  const P = [], N = [], T = [], out = { p: [], n: [], t: [], f: [] }, seen = new Map();
  let bare = false, flat = false;
  for (const line of text.split(/\r?\n/)) {
    const w = line.trim().split(/\s+/);
    if (w[0] === 'v') P.push(w.slice(1, 4).map(Number));
    else if (w[0] === 'vn') N.push(w.slice(1, 4).map(Number));
    else if (w[0] === 'vt') T.push([Number(w[1]), 1 - Number(w[2] ?? 0)]);
    else if (w[0] === 'f') {
      const ids = w.slice(1).map(c => {
        if (seen.has(c)) return seen.get(c);
        const [a, b, n] = c.split('/').map((x, i) => x ? (Number(x) < 0 ? [P, T, N][i].length + Number(x) : Number(x) - 1) : -1);
        if (!P[a]) throw Error('a face names a vertex that is not there: ' + c);
        out.p.push(P[a]); out.t.push(T[b] ?? [0, 0]); out.n.push(N[n] ?? [0, 0, 0]);
        if (!T[b]) bare = true;
        if (!N[n]) flat = true;
        seen.set(c, out.p.length - 1);
        return out.p.length - 1;
      });
      for (let i = 2; i < ids.length; i++) out.f.push([ids[0], ids[i - 1], ids[i]]);
    }
  }
  if (bare) out.t = null;
  if (flat) out.n = null;
  return out;
}
const mul = (a, b) => Array.from({ length: 16 }, (_, i) => [0, 1, 2, 3].reduce((s, k) => s + a[k * 4 + i % 4] * b[(i >> 2) * 4 + k], 0));
function matrixOf(n) {
  if (n.matrix) return n.matrix;
  const [x, y, z, w] = n.rotation ?? [0, 0, 0, 1], [a, b, c] = n.scale ?? [1, 1, 1], t = n.translation ?? [0, 0, 0];
  return [(1 - 2 * (y * y + z * z)) * a, 2 * (x * y + z * w) * a, 2 * (x * z - y * w) * a, 0, 2 * (x * y - z * w) * b, (1 - 2 * (x * x + z * z)) * b, 2 * (y * z + x * w) * b, 0, 2 * (x * z + y * w) * c, 2 * (y * z - x * w) * c, (1 - 2 * (x * x + y * y)) * c, 0, ...t, 1];
}
export function readGlb(b) {
  if (b.length < 28 || b.toString('latin1', 0, 4) !== 'glTF' || b.readUInt32LE(4) !== 2) throw Error('not a GLB (glTF 2 binary)');
  const len = b.readUInt32LE(12), j = JSON.parse(b.toString('utf8', 20, 20 + len)), bin = b.subarray(20 + len + 8);
  const read = k => {
    const a = j.accessors[k], v = j.bufferViews[a.bufferView];
    if (!v || a.sparse) throw Error('compressed or sparse geometry is not read: export plain vertices');
    const c = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type], [w, f] = { 5126: [4, 'readFloatLE'], 5125: [4, 'readUInt32LE'], 5123: [2, 'readUInt16LE'], 5122: [2, 'readInt16LE'], 5121: [1, 'readUInt8'], 5120: [1, 'readInt8'] }[a.componentType];
    const step = v.byteStride || c * w, at = (v.byteOffset || 0) + (a.byteOffset || 0), most = a.normalized ? { 5123: 65535, 5122: 32767, 5121: 255, 5120: 127 }[a.componentType] : 1;
    return Array.from({ length: a.count }, (_, i) => Array.from({ length: c }, (_, q) => bin[f](at + i * step + q * w) / most));
  };
  const out = { p: [], n: [], t: [], f: [] };
  let bare = false, flat = false, material = null;
  const visit = (id, parent) => {
    const node = j.nodes[id], m = mul(parent, matrixOf(node));
    if (node.mesh !== undefined) for (const prim of j.meshes[node.mesh].primitives) {
      if ((prim.mode ?? 4) !== 4) continue;
      const base = out.p.length, pos = read(prim.attributes.POSITION);
      for (const [x, y, z] of pos) out.p.push([0, 1, 2].map(r => m[r] * x + m[4 + r] * y + m[8 + r] * z + m[12 + r]));
      if (prim.attributes.NORMAL !== undefined) for (const [x, y, z] of read(prim.attributes.NORMAL)) { const v = [0, 1, 2].map(r => m[r] * x + m[4 + r] * y + m[8 + r] * z), l = Math.hypot(...v) || 1; out.n.push(v.map(q => q / l)); } else { flat = true; for (const _ of pos) out.n.push([0, 0, 0]); }
      if (prim.attributes.TEXCOORD_0 !== undefined) out.t.push(...read(prim.attributes.TEXCOORD_0)); else { bare = true; for (const _ of pos) out.t.push([0, 0]); }
      const ix = prim.indices !== undefined ? read(prim.indices).map(x => x[0]) : pos.map((_, i) => i);
      for (let i = 0; i + 2 < ix.length; i += 3) out.f.push([base + ix[i], base + ix[i + 1], base + ix[i + 2]]);
      material ??= j.materials?.[prim.material]?.pbrMetallicRoughness ?? null;
    }
    for (const c of node.children ?? []) visit(c, m);
  };
  const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  for (const id of j.scenes?.[j.scene ?? 0]?.nodes ?? j.nodes.map((_, i) => i)) visit(id, I);
  if (bare) out.t = null;
  if (flat) out.n = null;
  const image = j.images?.[j.textures?.[material?.baseColorTexture?.index]?.source];
  if (image?.bufferView !== undefined && !bare) { const v = j.bufferViews[image.bufferView]; out.image = { bytes: bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength), ext: /png/.test(image.mimeType) ? '.png' : '.jpg' }; }
  // glTF colours are linear, a picture's are not.
  else if (material?.baseColorFactor) out.colour = material.baseColorFactor.slice(0, 3).map(v => v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055);
  return out;
}
function readPlain(o, up) {
  const turn = up === 'y' ? v => v.map(Number) : ([x, y, z]) => [Number(x), Number(z), -Number(y)];
  const p = o.vertices.map(turn), f = o.triangles.map(t => t.map(Number));
  if (p.some(v => v.length !== 3 || !v.every(Number.isFinite))) throw Error('vertices are [x, y, z] in metres');
  if (f.some(t => t.length !== 3 || !t.every(i => Number.isInteger(i) && i >= 0 && i < p.length))) throw Error('triangles are [a, b, c], places in vertices counted from 0');
  if (o.uvs && o.uvs.length !== p.length || o.normals && o.normals.length !== p.length) throw Error('uvs and normals: one for each vertex');
  return { p, f, t: o.uvs ? o.uvs.map(v => v.map(Number)) : null, n: o.normals ? o.normals.map(turn) : null };
}

const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const usable = (s, [a, b, c]) => a !== b && b !== c && a !== c && Math.hypot(...cross(sub(s.p[b], s.p[a]), sub(s.p[c], s.p[a]))) > 1e-12;

// Fewer triangles: vertices in one cell of a grid become one, on a grid as fine as the number allows. The way a surface
// faces is part of the cell, so thin walls keep both sides.
export function simplify(s, most) {
  const faces = s.f.filter(t => usable(s, t));
  if (faces.length <= most) return { ...s, f: faces };
  const lo = [0, 1, 2].map(k => Math.min(...s.p.map(v => v[k]))), hi = [0, 1, 2].map(k => Math.max(...s.p.map(v => v[k]))), long = Math.max(...sub(hi, lo));
  const face = s.p.map(() => [0, 0, 0]);
  for (const [a, b, c] of faces) { const n = cross(sub(s.p[b], s.p[a]), sub(s.p[c], s.p[a])); for (const i of [a, b, c]) for (let k = 0; k < 3; k++) face[i][k] += n[k]; }
  const at = cells => {
    const size = long / cells, map = new Map(), to = s.p.map((v, i) => {
      const n = face[i], big = [0, 1, 2].reduce((m, k) => Math.abs(n[k]) > Math.abs(n[m]) ? k : m, 0);
      const key = v.map((x, k) => Math.floor((x - lo[k]) / size)).join() + (n[big] < 0 ? '-' : '+') + big;
      if (!map.has(key)) map.set(key, i);
      return map.get(key);
    }), f = [], have = new Set();
    for (const t of faces) { const q = t.map(i => to[i]), id = q.toSorted((a, b) => a - b).join(); if (usable(s, q) && !have.has(id)) { have.add(id); f.push(q); } }
    return f;
  };
  let a = 2, b = 1024, best = at(2);
  while (b - a > 1) { const m = (a + b) >> 1, f = at(m); if (f.length <= most) { a = m; best = f; } else b = m; }
  return { ...s, f: best };
}

// Triangles run the way their outside is seen from. A shape written the other way round would be seen from within: its own
// normals tell, or for a closed shape without them the volume it encloses.
export function outward(s) {
  let agree = 0, volume = 0, area = 0;
  for (const [a, b, c] of s.f) {
    const n = cross(sub(s.p[b], s.p[a]), sub(s.p[c], s.p[a])), l = Math.hypot(...n);
    area += l;
    if (s.n) { const m = [0, 1, 2].map(k => s.n[a][k] + s.n[b][k] + s.n[c][k]); agree += Math.sign(n[0] * m[0] + n[1] * m[1] + n[2] * m[2]) * l; } else { const q = cross(s.p[b], s.p[c]); volume += s.p[a][0] * q[0] + s.p[a][1] * q[1] + s.p[a][2] * q[2]; }
  }
  if (s.n ? agree >= 0 : volume >= 0 || !closed(s)) return s;
  return { ...s, f: s.f.map(([a, b, c]) => [a, c, b]), turned: true };
}
function closed(s) {
  const at = new Map(), id = s.p.map(v => { const k = v.map(x => Math.round(x * 1e5)).join(); if (!at.has(k)) at.set(k, at.size); return at.get(k); }), edges = new Map();
  for (const t of s.f) for (let i = 0; i < 3; i++) { const a = id[t[i]], b = id[t[(i + 1) % 3]]; if (a === b) continue; const k = a < b ? a + '_' + b : b + '_' + a; edges.set(k, (edges.get(k) || 0) + (a < b ? 1 : -1)); }
  return ![...edges.values()].some(Boolean);
}

// Stands on its lowest point, its middle over the origin, at the size asked for.
export function settle(s, { heightM, sizeM, scale }) {
  const used = [...new Set(s.f.flat())];
  const lo = [0, 1, 2].map(k => used.reduce((m, i) => Math.min(m, s.p[i][k]), Infinity)), hi = [0, 1, 2].map(k => used.reduce((m, i) => Math.max(m, s.p[i][k]), -Infinity)), d = sub(hi, lo);
  const by = heightM ? heightM / d[1] : sizeM ? sizeM / Math.max(...d) : scale ?? 1;
  if (!(by > 0) || !Number.isFinite(by)) throw Error('the shape has no size along that side');
  const mid = [(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2];
  return { ...s, p: s.p.map(v => sub(v, mid).map(x => x * by)), size: d.map(x => x * by) };
}
// One vertex for each corner that differs in place, facing or picture, in the game's axes. Without normals of its own a
// surface is smooth where its faces meet at less than 40 degrees and has an edge elsewhere.
export function corners(s) {
  const out = { p: [], n: [], t: [], f: [] }, id = new Map(), where = new Map(), near = v => v.map(x => Math.round(x * 1e4)).join();
  const faces = s.f.map(([a, b, c]) => { const n = cross(sub(s.p[b], s.p[a]), sub(s.p[c], s.p[a])), l = Math.hypot(...n) || 1; return { n, u: n.map(x => x / l) }; });
  const spot = s.n ? null : s.p.map(near);
  if (!s.n) s.f.forEach((t, i) => { for (const v of t) { const k = spot[v]; if (!where.has(k)) where.set(k, []); where.get(k).push(i); } });
  s.f.forEach((t, i) => out.f.push(t.map(v => {
    let n = s.n?.[v];
    if (!n) {
      const sum = [0, 0, 0], u = faces[i].u;
      for (const j of where.get(spot[v])) { const w = faces[j]; if (w.u[0] * u[0] + w.u[1] * u[1] + w.u[2] * u[2] > 0.766) for (let k = 0; k < 3; k++) sum[k] += w.n[k]; }
      const l = Math.hypot(...sum);
      n = l ? sum.map(x => x / l) : u;
    }
    const uv = s.t?.[v] ?? [0.5, 0.5], key = v + '|' + n.map(x => Math.round(x * 100)).join() + '|' + uv.map(x => Math.round(x * 4096)).join();
    if (!id.has(key)) { id.set(key, out.p.length); const g = ([x, y, z]) => [x, -z, y]; out.p.push(g(s.p[v])); out.n.push(g(n)); out.t.push(uv); }
    return id.get(key);
  })));
  // The game keeps texture coordinates between -4 and 4: whole turns of the picture change nothing.
  for (const k of [0, 1]) { const lo = out.t.reduce((m, v) => Math.min(m, v[k]), Infinity), hi = out.t.reduce((m, v) => Math.max(m, v[k]), -Infinity), by = Math.round((lo + hi) / 2); if (by) for (const v of out.t) v[k] -= by; }
  return out;
}
// The shape as the donor can hold it: made simpler until the vertices, the triangles and their bytes fit.
export function fitInto(s, room) {
  let most = room.triangles;
  for (let i = 0; i < 12; i++) {
    const simple = simplify(s, most), c = corners(simple), list = groups(c.f, c.p.length), over = Math.max(c.p.length / room.vertices, bytesFor(list) / room.bytes, c.f.length / room.triangles);
    if (over <= 1) return { simple, corners: { ...c, list } };
    most = Math.floor(simple.f.length / over * 0.96);
  }
  throw Error('the shape could not be made to fit');
}

export function install(ctx) {
  const { GtaError, op, me, sleep, round, globals, handleOf } = ctx;
  let tool = null;
  async function vicerpf() {
    if (tool) return tool;
    const m = await import('../../../tools/vicerpf-client.mjs').catch(() => null), v = m?.VICERPF_VERSION;
    if (!v || (v[0] === 0 && v[1] < 8)) throw new GtaError('Shapes of your own need vicerpf 0.8 or newer: unpack its Windows release (github.com/0x000NULL/vicerpf) into tools/ext/vicerpf/.');
    if (!m.GAME) throw new GtaError('Shapes of your own need the game\'s own files: put "gameFiles": "<folder with levels.rpf>" in auteur.local.json.');
    return tool = { exe: m.VICERPF, game: m.GAME.replaceAll('\\', '/'), run: async (...a) => { try { return (await exec(m.VICERPF, a, { maxBuffer: 1 << 28, windowsHide: true })).stdout; } catch (e) { throw new GtaError('vicerpf: ' + String(e.stderr || e.message).trim().split(/\r?\n/)[0]); } } };
  }
  const loaded = async () => (await op('texture.list', {})).textures;
  const keyOf = d => 'mesh:' + d.model;
  const tag = d => path.join(folderOf(DIR, ctx), d.model, 'holds.txt'), holds = d => { try { return fs.readFileSync(tag(d), 'utf8'); } catch { return null; } };

  // A model stays in the game's memory once it was shown, so a donor takes one shape for as long as the game runs.
  const USED = () => path.join(folderOf(DIR, ctx), 'used.json');
  async function used() {
    const pid = (ctx.s.h ?? ctx.E.bridge.hello)?.pid ?? 0;
    try { const u = JSON.parse(fs.readFileSync(USED(), 'utf8')); if (u.pid === pid) return u; } catch { /* none yet */ }
    return { pid, models: [] };
  }

  // What never changes about a donor: its bytes and where its pieces lie. Asked of vicerpf once per game folder.
  async function donorFiles(d) {
    const { game, run } = await vicerpf(), dir = path.join(DIR, 'donors', d.model), known = path.join(dir, 'known.json'), stamp = game + '|' + fs.statSync(game + '/levels.rpf').mtimeMs;
    try { const k = JSON.parse(fs.readFileSync(known, 'utf8')); if (k.stamp === stamp) return { ...k, body: fs.readFileSync(path.join(dir, 'model.bin')) }; } catch { /* not yet */ }
    fs.mkdirSync(dir, { recursive: true });
    const inner = PROPS + d.archive, entry = `${inner}/${d.model}.zdr`, row = (text, p) => { const l = text.split(/\r?\n/).find(x => x.includes(`"path":"${p}"`)); if (!l) throw new GtaError('mesh: this game has no ' + p); return JSON.parse(l); };
    const [outer, list, loose] = await Promise.all([run('ls', '-l', '--json', game + '/levels.rpf'), run('ls', '-l', '--json', `${game}/${inner}`), exec((await vicerpf()).exe, ['cat', '--loose', `${game}/${entry}`], { maxBuffer: 1 << 28, windowsHide: true, encoding: 'buffer' })]);
    const arc = row(outer, inner), ent = row(list, entry);
    if (ent.encrypted || !ent.chunk_sizes?.length) throw new GtaError(`mesh: ${d.model} is stored another way in this game`);
    let at = arc.offset + ent.offset + ent.lead, from = 0;
    const pieces = ent.chunk_sizes.map((size, i) => { const [stored, pad] = ent.chunk_stored[i], x = { offset: at, stored, size, from }; at += stored + pad; from += size; return x; });
    const body = loose.stdout.subarray(16);
    if (body.length !== from) throw new GtaError(`mesh: ${d.model} is ${body.length} bytes, its pieces hold ${from}`);
    fs.writeFileSync(path.join(dir, 'model.bin'), body);
    const k = { stamp, virt: ent.virtual, pieces };
    fs.writeFileSync(known, JSON.stringify(k));
    return { ...k, body };
  }

  function shapeOf(source, up) {
    try {
      if (source && typeof source === 'object' && source.vertices && source.triangles) return readPlain(source, up ?? 'z');
      if (typeof source !== 'string') throw Error('give a .obj or .glb file, or { vertices, triangles }');
      if (!fs.existsSync(source)) throw Error('there is no file ' + source);
      const b = fs.readFileSync(source);
      if (b.length > 256 << 20) throw Error('the file is over 256 MB');
      const s = /\.obj$/i.test(source) ? readObj(b.toString('utf8')) : readGlb(b);
      if (up === 'z') { const t = ([x, y, z]) => [x, z, -y]; s.p = s.p.map(t); if (s.n) s.n = s.n.map(t); }
      return s;
    } catch (e) { throw new GtaError('mesh: ' + e.message); }
  }

  const load = async (source, opts) => { const { dress, geo, ...r } = await prepare(source, opts, false); return r; };
  async function prepare(source, opts = {}, mayDress) {
    const extra = Object.keys(opts).filter(k => !['picture', 'heightM', 'sizeM', 'scale', 'up', 'gloss', 'fit'].includes(k));
    if (extra.length) throw new GtaError(`mesh: unknown option ${extra.join(', ')}.`);
    const { game, exe } = await vicerpf();
    let shape = shapeOf(source, opts.up);
    if (!shape.f.length) throw new GtaError('mesh: the shape has no triangles.');
    const wanted = shape.f.length;
    let picture = opts.picture ?? shape.colour ?? '#C8C8C8';
    if (opts.picture === undefined && shape.image) { fs.mkdirSync(DIR, { recursive: true }); picture = path.join(DIR, crypto.createHash('sha256').update(shape.image.bytes).digest('hex').slice(0, 16) + shape.image.ext); fs.writeFileSync(picture, shape.image.bytes); }
    const look = readPicture(picture, { fit: opts.fit ?? 'stretch' }, GtaError);
    if (!look.flat && !shape.t) throw new GtaError('mesh: a picture needs the shape to have uvs (texture coordinates); a colour does not.');
    const gloss = Math.max(0, Math.min(1, Number(opts.gloss ?? 0.3)));
    const want = crypto.createHash('sha256').update(JSON.stringify([3, shape.p, shape.f, shape.t, shape.n, opts.heightM, opts.sizeM, opts.scale, look, gloss])).update(look.file ? fs.readFileSync(look.file) : '').digest('hex').slice(0, 24);
    const geo = crypto.createHash('sha256').update(JSON.stringify([3, shape.p, shape.f, shape.t, shape.n, opts.heightM, opts.sizeM, opts.scale, gloss])).digest('hex').slice(0, 24);
    const now = new Set((await loaded()).map(t => t.key)), same = DONORS.find(d => now.has(keyOf(d)) && holds(d)?.startsWith(want));
    if (same) return { ...JSON.parse(holds(same).slice(want.length)), reused: true, state: 'verified' };
    // The same shape in another picture: only the picture is new, and it goes on that one prop.
    const twin = mayDress && DONORS.find(d => { try { return now.has(keyOf(d)) && JSON.parse(holds(d).slice(want.length)).geo === geo; } catch { return false; } });
    if (twin) return { ...JSON.parse(holds(twin).slice(want.length)), picture: nameOf(look), dress: picture, reused: true, state: 'verified' };
    const was = await used(), free = DONORS.filter(d => !now.has(keyOf(d)) && !was.models.includes(d.model));
    if (!free.length) throw new GtaError(`mesh: all ${DONORS.length} donors have held a shape since the game started, and it keeps a model in memory until it is restarted. A shape that is loaded already can still stand anywhere, in any picture.`);
    // The smallest donor with some room to spare; else the largest there is, with a simpler shape.
    const donor = free.toReversed().find(d => d.triangles >= wanted * 1.1 && d.vertices >= Math.min(wanted * 3, shape.p.length * 1.5)) ?? free[0], known = await donorFiles(donor);
    let made, body;
    try {
      const main = readModel(known.body, known.virt).geometries.reduce((m, g) => g.triangles > m.triangles ? g : m);
      made = fitInto(settle(outward(shape), opts), { triangles: main.triangles, vertices: main.vertices, bytes: main.room });
      shape = made.simple;
      body = writeModel(known.body, known.virt, made.corners);
    } catch (e) { throw new GtaError('mesh: ' + e.message); }

    const dir = path.join(folderOf(DIR, ctx), donor.model);
    fs.rmSync(dir, { recursive: true, force: true });
    fs.mkdirSync(path.join(dir, 'model'), { recursive: true });
    for (const p of known.pieces) fs.writeFileSync(path.join(dir, 'model', p.offset + '.bin'), body.subarray(p.from, p.from + p.size));
    const texture = async (t, spec, n) => {
      const [width, height] = t.size.split('x').map(Number), out = path.join(dir, n), store = `${game}/data/ttdb/${t.store.replace('.ttpf', '').split('_')[1]}/${t.store}`;
      return { store: t.store, key: t.key, dir: out, pieces: await pieces(exe, store, t.key, { ...spec, width, height, box: [0, 0, width, height], aspect: 1 }, path.join(out, n + '.png'), out) };
    };
    const level = Math.round(gloss * 200).toString(16).padStart(2, '0').toUpperCase();
    const swaps = await Promise.all([
      { store: 'levels.rpf', key: keyOf(donor), dir: path.join(dir, 'model'), pieces: known.pieces.map(({ offset, stored, size }) => ({ offset, stored, size })) },
      texture(donor.base, look, 'base'),
      ...(donor.bump ? [texture(donor.bump, { background: '#8080FF' }, 'bump')] : []),
      texture(donor.shine, { background: '#' + level.repeat(3) }, 'shine'),
    ]);
    for (const s of swaps) await op('texture.swap', s);
    fs.writeFileSync(USED(), JSON.stringify({ ...was, models: [...was.models, donor.model] }));
    const r = { model: donor.model, geo, triangles: shape.f.length, sizeM: [shape.size[0], shape.size[2], shape.size[1]].map(v => round(v, 2)), ...(shape.f.length < wanted ? { simplifiedFrom: wanted } : {}), picture: nameOf(look) };
    fs.writeFileSync(tag(donor), want + JSON.stringify(r));
    return { ...r, reused: false, state: 'dispatched' };
  }

  const mesh = {
    load,
    async spawn(source, { at, heading = 0, pitch, roll, rot, collision = false, name, ...opts } = {}) {
      const tilt = ctx.turning.read(Object.fromEntries(Object.entries({ ...(rot === undefined ? { heading } : {}), pitch, roll, rot }).filter(([, v]) => v !== undefined)), 'mesh.spawn'); if (tilt) heading = tilt.heading;
      if (!at) { const p = await me.pos(), h = (await me.heading()) * Math.PI / 180; at = [p[0] - Math.sin(h) * 4, p[1] + Math.cos(h) * 4, p[2] - 1]; } else if (!Array.isArray(at)) at = await ctx.point(at);
      let r, entity, far, stood, boxed = null, reads = 0, dressed = 0;
      for (let tries = 0; tries < 2 && !reads; tries++) {
        r = await prepare(source, opts, true);
        entity = await globals.spawn.model(r.model, { at, heading });
        if (name) await entity.name(name);
        await entity.freeze(true);
        if (!collision) await entity.appearance({ collision: false }).catch(() => {});
        // With the heading again: the game makes every prop facing north, and this reads back that it was turned.
        stood = await entity.setPos(at, tilt ? { ...tilt, hold: true, exact: true } : { heading });
        // The donor fades out at 30 to 60 m, which is close by for a shape of ten metres.
        far = Math.round(Math.min(1500, Math.max(60, 40 * Math.max(...r.sizeM))));
        await entity.$.SET_ENTITY_LOD_DIST(far);
        // The game leaves a prop out of the picture by its model's box, which is the donor's: the shape has its own here.
        const [w, d, tall] = r.sizeM, box = await op('bounds.set', { entity: entity.handle, min: [-w / 2, -d / 2, 0], max: [w / 2, d / 2, tall] }).catch(e => ({ state: 'failed', reason: e.message }));
        boxed = box.state === 'verified' ? null : box.reason ?? 'the shape has no box of its own';
        for (let i = 0; i < 30 && !reads; i++) { reads = (await loaded()).find(t => t.key === 'mesh:' + r.model)?.reads ?? 0; if (!reads) await sleep(120); }
        if (r.dress !== undefined) { const p = await entity.setPicture(r.dress, opts.fit ? { fit: opts.fit } : { fit: 'stretch' }); dressed = p.state === 'verified' ? 1 : 0; break; }
        // Its picture is read when the shape is first drawn; a donor whose own picture was still in memory keeps that one.
        const cover = DONORS.find(d => d.model === r.model).base.key;
        if (reads) for (let i = 0; i < 25 && !dressed; i++) { dressed = (await loaded()).find(t => t.key === cover)?.reads ?? 0; if (!dressed) await sleep(120); }
        // The donor was in memory already, with its own shape: leave it, the next try takes another.
        if (!reads && tries === 0) { await entity.delete(); fs.writeFileSync(tag(DONORS.find(d => d.model === r.model)), 'not shown'); }
      }
      const { geo, dress, ...told } = r;
      return { entity, ...told, at: at.map(v => round(v, 2)), heading: round(stood.rot?.[2] ?? stood.value?.headingDeg ?? heading, 1), ...(tilt ? { rot: stood.rot } : {}), ...(stood.state === 'verified' ? {} : { placeNote: stood.warnings?.[0] ?? stood.reason ?? 'the game did not leave it exactly there' }), seenToM: far, ...(boxed ? { boxNote: `it can go out of the picture while part of it is in view: ${boxed}` } : {}), state: !reads ? 'failed' : dressed && !boxed && stood.state === 'verified' ? 'verified' : 'partial', ...(!reads ? { reason: `the game did not read the shape for ${r.model}: it still has that prop in memory` } : dressed ? {} : { reason: 'the shape is there; its picture has not been read yet (it is, once the shape is in view), or the game still had the old one in memory' }) };
    },
    async list() {
      const now = await loaded(), was = await used();
      return { shapes: now.filter(t => t.key.startsWith('mesh:')).map(t => ({ model: t.key.slice(5), reads: t.reads, ageS: t.ageS })), free: DONORS.filter(d => !now.some(t => t.key === keyOf(d)) && !was.models.includes(d.model)).map(d => ({ model: d.model, triangles: d.triangles })) };
    },
    async free(...args) {
      const model = oneOrAll(args, 'mesh.free', 'the model mesh.load gave (mesh.list() has them)', GtaError);
      let removed = 0;
      for (const d of DONORS) if (model === undefined || d.model === model) for (const key of [keyOf(d), d.base.key, d.bump?.key, d.shine.key].filter(Boolean)) removed += (await op('texture.unswap', { key })).removed ? (key.startsWith('mesh:') ? 1 : 0) : 0;
      return { removed };
    },
  };
  return { globals: { mesh } };
}

export const checks = [
  { name: 'a pyramid from its corners, gold, twice', in: ['game'], changes: true, code: 'const p = await me.pos(), v = [[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0], [0, 0, 1.6]], s = { vertices: v, triangles: [[0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4], [0, 2, 1], [0, 3, 2]] }; const a = await mesh.spawn(s, { at: [p[0] + 4, p[1], p[2] - 1], picture: "#D4AF37", heightM: 2 }); const t = Date.now(), b = await mesh.spawn(s, { at: [p[0] + 7, p[1], p[2] - 1], picture: "#D4AF37", heightM: 2, name: "second pyramid" }); try { log({ ...a, entity: a.entity.handle }, Date.now() - t, "ms again"); return (await entity("second pyramid")).handle === b.entity.handle && a.state === "verified" && a.triangles === 6 && Math.abs(a.sizeM[2] - 2) < 0.02 && b.model === a.model && b.reused } finally { await a.entity.delete(); await b.entity.delete() }' },
  { name: 'the same shape in another colour takes no new donor', in: ['game'], changes: true, code: 'const p = await me.pos(), v = [[-1, -1, 0], [1, -1, 0], [1, 1, 0], [-1, 1, 0], [0, 0, 1.6]], s = { vertices: v, triangles: [[0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4], [0, 2, 1], [0, 3, 2]] }; const a = await mesh.spawn(s, { at: [p[0] + 4, p[1], p[2] - 1], picture: "#D4AF37", heightM: 2 }), n = (await mesh.list()).free.length, b = await mesh.spawn(s, { at: [p[0] + 7, p[1], p[2] - 1], picture: "#1565C0", heightM: 2 }); try { log(b.model, b.picture, b.state); return b.model === a.model && b.state === "verified" && (await mesh.list()).free.length === n } finally { await a.entity.delete(); await b.entity.delete() }' },
  { name: 'a ball and a cube are drawn in every picture, close by and far away', in: ['game'], changes: true, timeoutS: 120, code: `const p = await me.pos(), at = [p[0] + 5, p[1], p[2] - 1], dir = (await capture.status()).outDir;
const n = 16, v = [], t = []; for (let i = 0; i <= n; i++) for (let k = 0; k <= 2 * n; k++) { const a = i / n * Math.PI, b = k / n * Math.PI; v.push([Math.sin(a) * Math.cos(b), Math.sin(a) * Math.sin(b), 1 + Math.cos(a)]); } for (let i = 0; i < n; i++) for (let k = 0; k < 2 * n; k++) { const q = i * (2 * n + 1) + k, r = q + 2 * n + 1; t.push([q, r, q + 1], [q + 1, r, r + 1]); }
const c = 1.2, cube = { vertices: [[-c, -c, 0], [c, -c, 0], [c, c, 0], [-c, c, 0], [-c, -c, 2 * c], [c, -c, 2 * c], [c, c, 2 * c], [-c, c, 2 * c]], triangles: [[0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7], [4, 5, 6], [4, 6, 7], [0, 2, 1], [0, 3, 2]] };
const seen = []; for (const [shape, colour] of [[{ vertices: v, triangles: t }, "#FF00FF"], [cube, "#FF00FF"]]) { const m = await mesh.spawn(shape, { at, picture: colour, gloss: 0 }); try {
  for (let i = 0; i < 8; i++) { const far = i > 5, pic = await shot({ focus: m.entity, distance: far ? 70 : 6, height: far ? 6 : 1.6, angleDeg: far ? 20 : 110, ...(far ? { fov: 5 } : {}), format: "png", maxWidth: 480, overlay: false, attach: false, save: dir + "/check-mesh.png" }); seen.push(+vision.colourIn(pic.saved, [0.3, 0.2, 0.7, 0.9], colour).fraction.toFixed(3)); } } finally { await m.entity.delete(); } }
// Not drawn reads 0. In every picture it is as large as in the others from the same distance, to a tenth.
const alike = l => Math.min(...l) >= 0.9 * Math.max(...l); log(seen); return seen.length === 16 && [0, 8].every(k => { const near = seen.slice(k, k + 6), far = seen.slice(k + 6, k + 8); return near.every(s => s > 0.1) && far.every(s => s > 0.015) && alike(near) && alike(far); })` },
  { name: 'a shape stands at the heading asked for, frozen and let go', in: ['game'], changes: true, code: 'const p = await me.pos(), v = [[-1, -0.3, 0], [1, -0.3, 0], [1, 0.3, 0], [-1, 0.3, 0], [0, 0, 1.6]], s = { vertices: v, triangles: [[0, 1, 4], [1, 2, 4], [2, 3, 4], [3, 0, 4], [0, 2, 1], [0, 3, 2]] }; const off = (a, b) => Math.abs((a - b + 540) % 360 - 180), seen = []; for (const heading of [70, 215]) { const m = await mesh.spawn(s, { at: [p[0] + 4, p[1], p[2] - 1], heading, picture: "#D4AF37" }); try { seen.push([heading, m.heading, await m.entity.heading()]); await m.entity.freeze(false); await sleep(300); seen.push([heading, m.heading, await m.entity.heading()]); } finally { await m.entity.delete(); } } log(seen); return seen.every(([want, told, is]) => off(want, told) < 1 && off(want, is) < 3)' },
  { name: 'what is no shape is refused', code: 'let n = 0; for (const x of [null, "C:/nothing/here.obj", { vertices: [[0, 0, 0]], triangles: [[0, 1, 2]] }, { vertices: [[0, 0, 0]], triangles: [] }]) try { await mesh.load(x) } catch { n++ } return n === 4' },
];
