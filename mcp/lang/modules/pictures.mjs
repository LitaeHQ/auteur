// Pictures of one's own on things in the game: an image file, an exact colour or words, on the material of one entity,
// or hung on a wall.
//
// How it works. A prop's picture is a texture in one of the game's texture stores, read from disk in pieces when the prop
// streams in. ViceHook can hand the game other bytes for those pieces, and vicerpf makes the bytes from a PNG. So a
// poster prop nobody has used yet is chosen as the carrier, its texture gets the new picture, the poster is made for a
// moment out of sight, and the texture it then holds is bound to the wanted entity's own copy of its material. No game
// file is changed and nothing is left once the addon unloads.
import { spawn as run } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { parseColour } from './materials.mjs';
import { oneOrAll } from '../given.mjs';
import { anglesOf, matrixOf, times } from '../attitude.mjs';

const DIR = path.join(os.tmpdir(), 'auteur-pictures');
// What a game has loaded is noted for that game alone. Two games run side by side, and with one folder for both a colour the
// first had put in a carrier was taken for the second's too: a crate asked to be red came out in the magenta its own held.
const swept = new Set();
export function folderOf(base, ctx) {
  const pid = (ctx.s?.h ?? ctx.E?.bridge?.hello)?.pid ?? 0;
  // The folders of games that are gone are of no use to anybody.
  if (!swept.has(base)) {
    swept.add(base);
    let names = []; try { names = fs.readdirSync(base); } catch { /* the first picture of all */ }
    for (const n of names) {
      const of = Number(/^game-(\d+)$/.exec(n)?.[1] ?? 0);
      if (of && of !== pid) try { process.kill(of, 0); } catch (e) { if (e.code === 'ESRCH') fs.rmSync(path.join(base, n), { recursive: true, force: true }); }
    }
  }
  return path.join(base, 'game-' + pid);
}
// Poster props with a texture of their own, by its size: model and the texture's 64-bit name. The store follows from the
// name's last two bits. Those that stand in the fewest places come first: while a picture is loaded, a poster of that
// model on a wall somewhere shows it too.
const CARRIERS = {
  '512x512': 'mint_2d_poster_hair_beauty_03b e72e3a6e4c671fa8,mint_2d_poster_hair_beauty_04b f287f6bb91d7efcb,mint_2d_poster_hair_beauty_04d 555c448918e0c04d,mint_2d_poster_movie_contemporary_06a ea37ad98dbc91b86,mint_2d_poster_hair_beauty_04c 23003bd801f8e10e,mint_2d_poster_movie_contemporary_07a 3d131b8e4d8bcafc,mint_2d_poster_hair_beauty_04a ff7ca49f9c832871,mint_2d_poster_movie_contemporary_01a c061e624c988225f,mint_2d_poster_movie_contemporary_05a ba0cee785a945e18,mint_poster_alcohol_15c 4787d7961ddb955d,mint_2d_poster_movie_contemporary_04a 3287ca73a8016cc0,mint_2d_poster_softdrink_03c b070e58ec458408d,mint_2d_poster_fitness_01b 510283e0463898fc,mint_2d_poster_health_01c b630b5dd459e568d,mint_2d_poster_health_02a 89fe0df2a80dd451,mint_2d_poster_movie_contemporary_02a 2eb30e8350c3bf1a,mint_2d_poster_softdrink_03b b2fd8ca7bae86c28,mint_poster_alcohol_11c ce530b0f5aedaef5,mint_poster_sport_01b b6e9f48811c9960f,mint_2d_poster_fitness_01d f265f09dbac5766a,mint_2d_poster_health_01a dd45f18c4a0646dd,mint_2d_poster_health_02b e9fbcc6643e34728,mint_2d_poster_health_02c e2c4d4c77a7ec20d,mint_2d_poster_office_05a 2ebd19b8a16ce75b,mint_2d_poster_animal_02a 60c8e472ecc09cbf,mint_2d_poster_scenic_02a 6fc55a736f60b1c9,mint_2d_poster_softdrink_04b 3674ff90196e3675,mint_2d_poster_softdrink_05a 33fd1f29cada31fa,mint_poster_music_05a 843ee6c08aabe7b7,mint_2d_poster_fitness_01a e496278ced27af84,mint_2d_poster_office_03a d1befd2995991e03,mint_2d_poster_office_04a 45f1fbedceb6e366',
  '1024x1024': 'mint_2d_poster_game_retro_05a 49441f82705e9bab,mint_2d_poster_game_retro_01a 3cb7d253b28506ef,mint_2d_poster_game_retro_02c 11ceddb9f28c25a7,mint_art_canvas_03d 2cf42114718bdbb9,mint_2d_poster_game_retro_02a 955a7a1759e23c84,mint_2d_poster_game_retro_02b cc6f81a6d98b57d0,mint_2d_poster_game_retro_03a 9e745a451074195c,mint_2d_inspect_poster_06a 384afa5252a1d36c,mint_2d_inspect_poster_07a 74f207c6c31f8a7b,mint_2d_poster_game_retro_01b 8d3f152a51501053,mint_art_canvas_02e 39ff1c815e8c6e97,mint_art_canvas_02d 788480536a3ad3ab,mint_art_canvas_02c 1f35fa858c030f9b,mint_2d_poster_sport_04a c781a822ce87481b,mint_art_canvas_02b 0079dbfa59c2a784,mint_2d_poster_sport_05a 0ffd29a0a143fcc1,mint_art_canvas_02a 7a86b2d676fc84a1',
};
const storeOf = (key, kind = 'props') => ({ kind, store: `ttdb_${kind}_${Number(BigInt('0x' + key) & 3n)}_3.ttpf` });
const POOL = Object.fromEntries(Object.entries(CARRIERS).map(([size, list]) => [size, list.split(',').map(x => { const [model, key] = x.split(' '); return { model, key, ...storeOf(key) }; }).filter(c => !/art_canvas/.test(c.model))]));
// What is hung is a painter's canvas: flat, seen from the front, each with a texture of its own that can hold a picture
// directly. Model, texture, its size in pixels, the part of it the canvas shows (u0 v0 u1 v1) and metres wide and high;
// true when the texture is turned a quarter to the right on it.
const CANVASES = [
  ['mint_art_canvas_04c', '48cf8e150562b7f5', 'props', '1024x512', [0.07, 0.02, 0.93, 0.97], 2.31, 1.29],
  ['mint_art_canvas_03a', '8c093b27f2e7efbd', 'props', '1024x512', [0.07, 0.01, 0.93, 0.99], 2.33, 1.32],
  ['mint_art_canvas_03b', '804601488f65d56b', 'props', '1024x512', [0.07, 0.01, 0.93, 0.99], 2.33, 1.32],
  ['mint_art_canvas_03c', '17c60374576c0181', 'interiors', '1024x512', [0.07, 0.01, 0.93, 0.99], 2.33, 1.32],
  ['mint_art_canvas_04d', 'b67f22bee370cf68', 'props', '1024x512', [0.06, 0, 0.94, 1], 2.33, 1.32],
  ['mint_art_canvas_05b', 'b239c856f90c75b3', 'interiors', '1024x512', [0.02, 0.02, 0.99, 0.98], 2.33, 1.32],
  ['mint_art_canvas_05c', 'db2965d59b2ae8cf', 'interiors', '1024x512', [0.02, 0.02, 0.99, 0.98], 2.33, 1.32],
  ['mint_art_canvas_05a', '2b3d568fb0e9b6bf', 'props', '1024x512', [0.02, 0.02, 0.99, 0.98], 2.33, 1.32],
  ['mint_art_canvas_04b', 'e7917c356e88a8f3', 'interiors', '1024x1024', [0.01, 0.13, 0.99, 0.87], 2.33, 1.75],
  ['mint_art_canvas_02b', '0079dbfa59c2a784', 'props', '1024x1024', [0, 0, 1, 0.69], 1.74, 1.21],
  ['mint_art_canvas_02c', '1f35fa858c030f9b', 'props', '1024x1024', [0, 0, 1, 0.69], 1.74, 1.21],
  ['mint_art_canvas_02d', '788480536a3ad3ab', 'props', '1024x1024', [0, 0, 1, 0.69], 1.74, 1.21],
  ['mint_art_canvas_02e', '39ff1c815e8c6e97', 'props', '1024x1024', [0, 0, 1, 0.69], 1.74, 1.21],
  ['mint_art_canvas_01a', 'f9727b32000d70cb', 'interiors', '1024x512', [0, 0, 1, 1], 1.03, 2.05, true],
].map(([model, key, kind, size, uv, widthM, heightM, turned]) => ({ model, key, ...storeOf(key, kind), size, uv, widthM, heightM, aspect: widthM / heightM, ...(turned ? { turned } : {}) }));
// The wide ones again, hung on their side: tall.
const ROLLED = CANVASES.filter(c => c.aspect > 1.5).map(c => ({ ...c, widthM: c.heightM, heightM: c.widthM, aspect: 1 / c.aspect, turned: true, roll: 90 }));
const CARRIER_NAMES = new Map([...Object.values(POOL).flat(), ...CANVASES].map(c => [c.key, c.model]));
const DIFFUSE = '0xC8E8C282';
const isBase = t => String(t.paramHash).toLowerCase() === DIFFUSE.toLowerCase();

export const api = [
  { name: 'Entity.setPicture', sig: 'entity.setPicture(picture, { shader, slot = "DiffuseTex", size = 1024, fit = "cover" } = {})',
    returns: '{ picture, carrier, shaders, scope, restore, state, reason? }', changes: 'the entity\'s own copy of its material; entity.restoreMaterials() puts it back', required: ['state', 'picture'],
    tags: ['picture', 'image', 'photo', 'texture', 'custom texture', 'own texture', 'png', 'jpg', 'logo', 'poster', 'exact colour', 'any colour', 'rgb', 'hex colour', 'paint anything', 'wrap', 'decal', 'print', 'skin', 'recolour', 'text on', 'sign'],
    summary: 'Put a picture of your own on one entity\'s material, leaving every other instance of the model alone. picture: a file path (PNG, JPEG, BMP, GIF, TIFF), an exact colour ("#3FA7D6", "teal", [r, g, b]: any RGB; for a plain colour entity.setMaterial({ color }) does more: it also takes the layers, the dirt and the model\'s own tint with it, and says per material what took it), or { text, color, background, font } for words, { file, fit, background }, or { chart: [colours], columns } for equal fields of known colours (row by row, a reference to compare against). shader picks the material (index, name or role from entity.materials(); default: all that have a base texture). The picture follows the model\'s own texture layout: flat things show it whole, others in patches; a colour looks right on anything. The first use of a picture takes 2 to 5 s, the same one again is instant. Vehicle paint: use vehicle.paint. Needs vicerpf 0.8 or newer in tools/ext/vicerpf and the game\'s files.',
    example: 'const crate = await spawn.model("prop_am_con_crate_01a"); return await crate.setPicture("#3FA7D6")' },
  { name: 'picture.hang', sig: 'picture.hang(picture, { at, heading, pitch, roll, rot, widthM = 2.3, shape: "wide" | "standard" | "tall", fit = "cover" } = {})', returns: '{ entity: Entity, at, headingDeg, widthM, heightM, wall?: { distanceM, behindAll, entity?, note? }, state, reason? }', changes: 'spawns one flat canvas prop', required: ['state', 'entity'],
    tags: ['poster', 'painting', 'billboard', 'sign', 'banner', 'screen', 'hang on the wall', 'photo frame', 'advert', 'image in the world', 'own picture', 'write text', 'words in the world', 'title card', 'logo'],
    summary: 'Hang a picture, a colour or words in the world as a flat canvas. Without at it goes on the wall in front of the player (up to 15 m), facing them; with at: [x, y, z] (its centre) and heading (the way it faces; pitch + turns its face up, roll its right side down) it stands anywhere, in the open too. widthM up to 4.5. The canvas nearest in shape to the picture is taken ("wide" 16:9, "standard" 3:2, "tall" 1:2) and the picture cut to fit (fit: "contain" keeps all of it). 14 different pictures at a time. Seen from the front only. entity.delete() takes it down.',
    example: 'const p = await me.pos(); return await picture.hang({ text: "GRAND OPENING", color: "#FFFFFF", background: "#C2185B" }, { at: [p[0] + 3, p[1], p[2] + 1], heading: 90 })' },
  { name: 'picture.list', sig: 'picture.list()  |  picture.free(picture?)', returns: 'list: { pictures: [{ key, carrier, reads, ageS }], free: { "512x512", "1024x1024", canvases } }; free: { removed, left }',
    tags: ['picture', 'texture', 'loaded', 'free', 'clean up'],
    summary: 'The pictures loaded now and how many more fit. picture.free() gives the carriers their own pictures back (things that already show yours keep it until the game drops the texture; entity.restoreMaterials() resets them).',
    example: 'return await picture.list()' },
];

// One colour is a PNG written here; a picture or words are drawn by picture.ps1.
function png(width, height, raw) {
  const chunk = (type, data) => { const b = Buffer.alloc(12 + data.length); b.writeUInt32BE(data.length, 0); b.write(type, 4, 'latin1'); data.copy(b, 8); b.writeUInt32BE(zlib.crc32(b.subarray(4, 8 + data.length)), 8 + data.length); return b; };
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', head), chunk('IDAT', zlib.deflateSync(raw, { level: 1 })), chunk('IEND', Buffer.alloc(0))]);
}
function flatPng({ out, width, height, background }) {
  const c = [1, 3, 5].map(i => parseInt(background.slice(i, i + 2), 16)), row = Buffer.alloc(1 + width * 3);
  for (let i = 0; i < width; i++) row.set(c, 1 + i * 3);
  fs.writeFileSync(out, png(width, height, Buffer.concat(Array(height).fill(row))));
}
// Several colours in equal fields, row by row, on the part of the picture that is seen (box). Fields end on whole blocks
// of four pixels, so that no field takes colour from its neighbour when the texture is compressed.
function chartPng({ out, width, height, chart, columns, box = [0, 0, width, height], turned }) {
  const rgb = chart.map(c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16))), rows = Math.ceil(chart.length / columns), raw = Buffer.alloc((1 + width * 3) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let u = ((x & ~3) + 2 - box[0]) / box[2], v = ((y & ~3) + 2 - box[1]) / box[3];
    if (turned) [u, v] = [v, 1 - u];
    const c = rgb[Math.max(0, Math.min(rows - 1, Math.floor(v * rows))) * columns + Math.max(0, Math.min(columns - 1, Math.floor(u * columns)))] ?? [0, 0, 0], at = y * (1 + width * 3) + 1 + x * 3;
    raw[at] = c[0]; raw[at + 1] = c[1]; raw[at + 2] = c[2];
  }
  fs.writeFileSync(out, png(width, height, raw));
}
export async function draw(spec) {
  if (spec.chart) return chartPng(spec);
  if (!spec.file && !spec.text) return flatPng(spec);
  await new Promise((resolve, reject) => {
    const p = run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(import.meta.dirname, '..', '..', 'picture.ps1')], { windowsHide: true });
    let err = '';
    const timer = setTimeout(() => p.kill(), 30000);
    p.stdout.resume();
    p.stderr.on('data', d => { err += d; });
    p.on('error', reject);
    p.on('close', code => { clearTimeout(timer); code === 0 && fs.existsSync(spec.out) ? resolve() : reject(new Error((err || 'the picture could not be drawn').trim().split(/\r?\n/)[0])); });
    p.stdin.end(JSON.stringify(spec));
  });
}
export function encode(exe, store, key, png, out) {
  return new Promise((resolve, reject) => {
    const p = run(exe, ['texture', 'encode', '--store', store, '--key', key, png, '-o', out], { windowsHide: true });
    let err = '';
    p.stdout.resume();
    p.stderr.on('data', d => { err += d; });
    p.on('error', reject);
    p.on('close', code => code === 0 ? resolve() : reject(new Error('vicerpf: ' + (err.trim().split(/\r?\n/)[0] || 'ended with ' + code))));
  });
}

// One colour needs no picture and no compressor: every block of the texture is the same, whatever its tiling.
const five = v => (v << 3) | (v >> 2), six = v => (v << 2) | (v >> 4);
// The pair of packed values whose mix (two thirds the first, one third the second) comes nearest to a value.
const mixes = most => { const open = most === 31 ? five : six; return Array.from({ length: 256 }, (_, want) => { let best = [0, 0], off = 999; for (let a = 0; a <= most; a++) for (let b = Math.max(0, a - 3); b <= Math.min(most, a + 3); b++) { const d = Math.abs((2 * open(a) + open(b)) / 3 - want) + Math.abs(a - b) * 0.01; if (d < off) { off = d; best = [a, b]; } } return best; }); };
let table = null;
export function flatBlock(dxgi, [r, g, b]) {
  if (dxgi === 71 || dxgi === 72) {
    table ??= { 31: mixes(31), 63: mixes(63) };
    const [R, G, B] = [table[31][r], table[63][g], table[31][b]], pack = i => R[i] << 11 | G[i] << 5 | B[i], out = Buffer.alloc(8);
    let first = pack(0), second = pack(1), index = 0xaaaaaaaa;                        // 2: two thirds the first
    if (first < second) { [first, second] = [second, first]; index = 0xffffffff; }    // 3: two thirds the second
    if (first === second) index = 0;
    out.writeUInt16LE(first, 0); out.writeUInt16LE(second, 2); out.writeUInt32LE(index, 4);
    return out;
  }
  if (dxgi === 98 || dxgi === 99) {
    // Mode 6: both ends the same colour, seven bits a channel and one they share, opaque.
    const low = [r, g, b].filter(v => v & 1).length >= 2 ? 1 : 0;
    let bits = 1n << 6n, at = 7n;
    for (const v of [r, g, b, 255]) for (let i = 0; i < 2; i++) { bits |= BigInt(Math.max(0, Math.min(127, (v - low + 1) >> 1))) << at; at += 7n; }
    if (low) bits |= 3n << at;
    const out = Buffer.alloc(16);
    out.writeBigUInt64LE(bits & 0xffffffffffffffffn, 0); out.writeBigUInt64LE(bits >> 64n, 8);
    return out;
  }
  return null;
}
// The pieces of a texture holding a picture, in out, listed in chunks.json: { offset, stored, size } each.
export async function pieces(exe, store, key, spec, png, out) {
  fs.mkdirSync(out, { recursive: true });
  if (!spec.file && !spec.text && !spec.chart) {
    const info = await new Promise(resolve => { const p = run(exe, ['texture', 'chunks', '--json', store, key], { windowsHide: true }); let s = ''; p.stdout.on('data', d => { s += d; }); p.stderr.resume(); p.on('error', () => resolve(null)); p.on('close', () => { try { resolve(JSON.parse(s)); } catch { resolve(null); } }); });
    const block = info?.chunks && flatBlock(info.dxgi, [1, 3, 5].map(i => parseInt(spec.background.slice(i, i + 2), 16)));
    if (block) {
      for (const c of info.chunks) fs.writeFileSync(path.join(out, c.offset + '.bin'), Buffer.alloc(c.size, block));
      fs.writeFileSync(path.join(out, 'chunks.json'), JSON.stringify({ chunks: info.chunks }));
    }
    if (block) return info.chunks.map(({ offset, stored, size }) => ({ offset, stored, size }));
  }
  await draw({ ...spec, out: png });
  await encode(exe, store, key, png, out);
  return JSON.parse(fs.readFileSync(path.join(out, 'chunks.json'), 'utf8')).chunks.map(({ offset, stored, size }) => ({ offset, stored, size }));
}
const hex = c => '#' + c.slice(0, 3).map(v => Math.round(Math.max(0, Math.min(1, v)) * 255).toString(16).padStart(2, '0')).join('').toUpperCase();

// What was asked, as picture.ps1 takes it. aspect: the shape of the surface it goes on.
export function readPicture(picture, { fit } = {}, GtaError) {
  const colour = c => hex(parseColour(c, 'picture', GtaError).rgba);
  const isFile = s => /[\\/]/.test(s) || /\.(png|jpe?g|bmp|gif|tiff?)$/i.test(s);
  const spec = {};
  let o = picture;
  if (typeof o === 'string') o = isFile(o) ? { file: o } : { background: o };
  else if (Array.isArray(o)) o = { background: o };
  if (!o || typeof o !== 'object') throw new GtaError('A picture is a file path, a colour ("#3FA7D6"), { text, color, background } or { file, fit }.');
  const unknown = Object.keys(o).filter(k => !['file', 'fit', 'background', 'text', 'color', 'colour', 'font', 'bold', 'chart', 'columns'].includes(k));
  if (unknown.length) throw new GtaError(`picture: unknown field ${unknown.join(', ')}. Allowed: file, fit, background, text, color, font, bold, chart, columns.`);
  if (o.file) {
    spec.file = path.resolve(String(o.file));
    if (!fs.existsSync(spec.file)) throw new GtaError('picture: there is no file ' + spec.file);
    spec.fit = o.fit || fit || 'cover';
    if (!['cover', 'contain', 'stretch'].includes(spec.fit)) throw new GtaError('picture: fit is "cover", "contain" or "stretch".');
  }
  if (o.text) { spec.text = String(o.text).slice(0, 400); spec.color = colour(o.color ?? o.colour ?? '#111111'); if (o.font) spec.font = String(o.font); if (o.bold === false) spec.bold = false; }
  if (o.background !== undefined) spec.background = colour(o.background);
  if (o.chart !== undefined) {
    if (!Array.isArray(o.chart) || !o.chart.length || o.chart.length > 64 || spec.file || spec.text) throw new GtaError('picture: chart is a list of 1 to 64 colours, without file or text.');
    spec.chart = o.chart.map(colour); spec.columns = Math.max(1, Math.min(o.chart.length, Math.round(Number(o.columns ?? Math.ceil(Math.sqrt(o.chart.length))))));
  }
  if (!spec.file && !spec.text && !spec.chart && !spec.background) throw new GtaError('picture: nothing to show. Give file, text or a colour.');
  spec.flat = !spec.file && !spec.text && !spec.chart;
  return spec;
}
export const contentKey = spec => crypto.createHash('sha256').update(JSON.stringify(spec)).update(spec.file ? fs.readFileSync(spec.file) : '').digest('hex').slice(0, 24);

export const nameOf = spec => spec.file ? path.basename(spec.file) : spec.text ? `"${spec.text}"` : spec.chart ? `chart of ${spec.chart.length} colours` : spec.background;
// The width and height in a PNG's or JPEG's header; null for others.
export function pictureSize(file) {
  const b = fs.readFileSync(file);
  if (b.length > 24 && b.toString('latin1', 1, 4) === 'PNG') return [b.readUInt32BE(16), b.readUInt32BE(20)];
  if (b[0] === 0xff && b[1] === 0xd8) for (let i = 2; i + 9 < b.length && b[i] === 0xff;) {
    const m = b[i + 1];
    if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)];
    i += 2 + b.readUInt16BE(i + 2);
  }
  return null;
}

export function install(ctx) {
  const { GtaError, op, call1, handleOf, me, sleep, round, globals } = ctx;
  let tool = null;
  async function vicerpf() {
    if (tool) return tool;
    const m = await import('../../../tools/vicerpf-client.mjs').catch(() => null);
    const v = m?.VICERPF_VERSION;
    if (!v || (v[0] === 0 && v[1] < 8)) throw new GtaError('Pictures of your own need vicerpf 0.8 or newer: unpack its Windows release (github.com/0x000NULL/vicerpf) into tools/ext/vicerpf/.');
    if (!m.GAME) throw new GtaError('Pictures of your own need the game\'s own files: put "gameFiles": "<folder with levels.rpf>" in auteur.local.json.');
    return tool = { exe: m.VICERPF, stores: path.join(m.GAME, 'data', 'ttdb') };
  }
  const loaded = async () => (await op('texture.list', {})).textures;
  const tagFile = key => path.join(folderOf(DIR, ctx), key, 'holds.txt');
  const holds = key => { try { return fs.readFileSync(tagFile(key), 'utf8'); } catch { return null; } };

  // The picture in a carrier's texture; the same picture again takes the carrier that has it.
  async function load(spec, pool, what) {
    const { exe, stores } = await vicerpf();
    const now = await loaded(), busy = new Set(now.map(t => t.key));
    const fullOf = c => { const [w, h] = c.size.split('x').map(Number), b = c.uv; return { ...spec, width: w, height: h, box: [b[0] * w, b[1] * h, (b[2] - b[0]) * w, (b[3] - b[1]) * h], aspect: round(c.aspect, 4), ...(c.turned ? { turned: true } : {}) }; };
    const same = pool.find(c => busy.has(c.key) && Math.abs(Math.log(c.aspect / pool[0].aspect)) < 0.3 && holds(c.key) === contentKey(fullOf(c)));
    if (same) return { ...same, reused: true };
    const carrier = pool.find(c => !busy.has(c.key));
    if (!carrier) throw new GtaError(`All ${pool.length} ${what} hold a picture: picture.free() lets them go.`);
    const full = fullOf(carrier), want = contentKey(full);
    const dir = path.join(folderOf(DIR, ctx), carrier.key);
    fs.rmSync(dir, { recursive: true, force: true });
    await op('texture.swap', { store: carrier.store, key: carrier.key, dir, pieces: await pieces(exe, path.join(stores, carrier.kind, carrier.store), carrier.key, full, path.join(dir, 'picture.png'), dir) });
    fs.writeFileSync(tagFile(carrier.key), want);
    return { ...carrier, reused: false };
  }

  // When every canvas has held a picture: those that stand nowhere any more are free again, if the game has had time to
  // drop their texture. It keeps one for minutes, and would show the old picture.
  async function reclaim() {
    const now = await loaded();
    if (CANVASES.some(c => !now.some(t => t.key === c.key))) return;
    const old = now.filter(t => t.ageS > 300 && CANVASES.some(c => c.key === t.key));
    if (!old.length) return;
    const models = old.map(t => CARRIER_NAMES.get(t.key));
    const there = await globals.world.pools({ kinds: 'objects', radius: 0, limit: 256, models }).catch(() => null);
    if (!there?.complete) return;
    const standing = new Set();
    for (const o of there.objects) standing.add(String(o.label ?? o.seen?.model ?? await o.name()).toLowerCase().replace(/^.*\(|\)$/g, ''));
    for (const t of old) if (!standing.has(CARRIER_NAMES.get(t.key))) await op('texture.unswap', { key: t.key });
  }

  // Makes the carrier out of sight until the game has read the picture, then hands it to work, which binds what it holds.
  async function withCarrier(carrier, work, { plain = false } = {}) {
    const p = await me.pos();
    const tmp = await globals.spawn.model(carrier.model, { at: [p[0], p[1], p[2] - 12] });
    try {
      await tmp.freeze(true);
      const t0 = Date.now();
      let reads = 0, sizeNow = 0, still = 0;
      while (Date.now() - t0 < 12000) {
        const [all, look] = await Promise.all([loaded(), tmp.materials({ params: false })]), mine = all.find(t => t.key === carrier.key);
        const tex = look.shaders.flatMap(s => s.textures || []).find(t => isBase(t));
        const width = tex?.width ?? tex?.dims?.[0] ?? 0;
        still = mine && mine.reads === reads && width === sizeNow && tex?.bound && reads > 0 ? still + 1 : 0;
        reads = mine?.reads ?? 0; sizeNow = width;
        if (still >= 2) break;
        await sleep(plain ? 30 : 150);  // one colour is the same at every size: a sharper copy that comes later changes nothing
      }
      if (!reads) return { state: 'failed', reason: `the game did not read the picture for ${carrier.model}: it still has that prop's own texture in memory (try again, another carrier is taken)`, reads };
      return { ...await work(tmp), reads };
    } finally { await tmp.delete().catch(() => {}); }
  }
  const bind = (entity, carrier, { shader, slot }) => withCarrier(carrier, tmp => entity.setMaterial({ ...(shader !== undefined ? { shader } : {}), texture: { from: tmp, slot, sourceSlot: DIFFUSE } }));
  // For entity.setMaterial: work gets a prop whose DiffuseTex is this one colour. Colours stay loaded, so the same again is quick.
  ctx.flatColour = async (colour, work) => {
    const spec = readPicture(colour, {}, GtaError), pool = POOL['512x512'].map(c => ({ ...c, size: '512x512', uv: [0, 0, 1, 1], aspect: 1 }));
    for (let tries = 0; ; tries++) {
      const carrier = await load(spec, pool, 'carriers of 512x512'), r = await withCarrier(carrier, work, { plain: true });
      if (r.reads) return r;
      fs.writeFileSync(tagFile(carrier.key), 'not shown');
      if (tries) throw new GtaError(r.reason);
    }
  };

  async function show(entity, spec, { shader, slot = 'DiffuseTex', size }) {
    const px = spec.flat ? 512 : Number(size) >= 1024 ? 1024 : 512, name = `${px}x${px}`;
    const pool = POOL[name].map(c => ({ ...c, size: name, uv: [0, 0, 1, 1], aspect: 1 }));
    // Only the materials that have that texture: a glass or a light without one is left out, not failed.
    let use = shader;
    if (use === undefined) {
      const all = (await entity.materials({ params: false })).shaders;
      use = all.filter(s => (s.textures || []).some(t => t.bound && isBase(t))).map(s => s.index);
      if (!use.length) return { state: 'unsupported', picture: null, reason: `none of its ${all.length} material(s) has a base texture (${all.map(s => s.name || s.hash).slice(0, 6).join(', ')}): name one with shader and its slot` };
    }
    let last;
    for (let tries = 0; tries < 2; tries++) {
      const carrier = await load(spec, pool, `carriers of ${name}`);
      last = { ...await bind(entity, carrier, { shader: use, slot }), carrier: carrier.model, key: carrier.key };
      if (last.reads) break;
      // The prop's own texture was in memory: that carrier is no use now. Leave it swapped, so the next try takes another.
      fs.writeFileSync(tagFile(carrier.key), 'not shown');
    }
    return { picture: nameOf(spec), carrier: last.carrier, shaders: last.confirmed ?? 0, scope: last.scope ?? null,
      restore: 'entity.restoreMaterials()', state: last.state, ...(last.reason ? { reason: last.reason } : {}), ...(last.warnings ? { warnings: last.warnings } : {}) };
  }

  const picture = {
    async hang(what, opts = {}) {
      const spec = readPicture(what, opts, GtaError);
      const width = Math.max(0.2, Math.min(4.5, Number(opts.widthM ?? 2.3)));
      const tilt = ctx.turning.read(Object.fromEntries(['heading', 'pitch', 'roll', 'rot'].filter(k => opts[k] !== undefined).map(k => [k, opts[k]])), 'picture.hang');
      let at = opts.at, heading = tilt?.heading ?? opts.heading, wall = null;
      if (!at) {
        const p = await me.pos(), h = (await me.heading()) * Math.PI / 180, dir = [-Math.sin(h), Math.cos(h)];
        const eye = [p[0], p[1], p[2] + 0.6];
        const hit = await globals.world.raycast(eye, [eye[0] + dir[0] * 15, eye[1] + dir[1] * 15, eye[2]], { flags: 'map,objects', ignore: me });
        if (!hit.hit || !hit.normal || Math.abs(hit.normal[2]) > 0.5) throw new GtaError('picture.hang: no wall within 15 m in front of the player. Give at: [x, y, z] and heading, or turn to a wall.');
        const n = Math.hypot(hit.normal[0], hit.normal[1]);
        at = [hit.pos[0] + hit.normal[0] / n * 0.04, hit.pos[1] + hit.normal[1] / n * 0.04, hit.pos[2] + 0.3];
        heading = Math.atan2(-hit.normal[0], hit.normal[1]) * 180 / Math.PI;
        wall = { distanceM: round(hit.distanceM ?? Math.hypot(hit.pos[0] - eye[0], hit.pos[1] - eye[1]), 2), ...(hit.entity ? { entity: hit.entity.handle } : {}) };
        // Is there wall behind all of it? A pillar or a corner leaves an edge in the air.
        const nx = hit.normal[0] / n, ny = hit.normal[1] / n, half = width / 2 * 0.95;
        const sides = await Promise.all([-1, 1].map(k => { const q = [at[0] - ny * half * k, at[1] + nx * half * k, at[2]]; return globals.world.raycast([q[0] + nx * 0.6, q[1] + ny * 0.6, q[2]], [q[0] - nx * 0.4, q[1] - ny * 0.4, q[2]], { flags: 'map,objects', ignore: me }); }));
        wall.behindAll = sides.every(x => x.hit);
        if (!wall.behindAll) wall.note = 'the wall is narrower than the picture or has a corner there: a smaller widthM, or at further along';
      } else {
        if (!Array.isArray(at) || at.length !== 3) at = await ctx.point(at);
        if (heading === undefined) { const p = await me.pos(); heading = Math.atan2(-(p[0] - at[0]), p[1] - at[1]) * 180 / Math.PI; }
      }
      // The canvases nearest in shape first; the shape can be named.
      const seen = spec.file ? pictureSize(spec.file) : null;
      const wanted = opts.shape ? { wide: 1.77, standard: 1.4, tall: 0.5 }[opts.shape] : seen ? seen[0] / seen[1] : 1.77;
      if (!wanted) throw new GtaError('picture.hang: shape is "wide" (16:9), "standard" (3:2) or "tall" (1:2).');
      const near = [...CANVASES, ...ROLLED].toSorted((x, y) => Math.abs(Math.log(x.aspect / wanted)) - Math.abs(Math.log(y.aspect / wanted)));
      await reclaim();
      let canvas = null, state = 'failed', reason = null, c = null, reads = 0, by = 1;
      for (let tries = 0; tries < 3 && state === 'failed'; tries++) {
        c = await load(spec, near, 'canvases');
        by = Math.min(1.95, width / c.widthM);
        canvas = await globals.spawn.model(c.model, { at });
        await canvas.freeze(true);
        // It shows its picture on the side its heading points away from.
        await canvas.setHeading(((heading + 180) % 360 + 360) % 360);
        if (Math.abs(by - 1) > 0.01) await canvas.scale(by);
        if (c.roll || tilt) await call1('SET_ENTITY_ROTATION', canvas, anglesOf(times(matrixOf([tilt?.pitch ?? 0, tilt?.roll ?? 0, heading]), matrixOf([0, c.roll ?? 0, 180]))).map(v => v * Math.PI / 180), 2, true);
        // Its origin is not its middle: put the middle where it was asked.
        const box = await globals.spatial.box(canvas).catch(() => null), mid = box?.centre ?? box?.center;
        if (mid) { const o = await canvas.pos(); await canvas.setPos([o[0] + at[0] - mid[0], o[1] + at[1] - mid[1], o[2] + at[2] - mid[2]]); }
        const t0 = Date.now();
        while (Date.now() - t0 < 3500 && !reads) { reads = (await loaded()).find(t => t.key === c.key)?.reads ?? 0; if (!reads) await sleep(120); }
        if (reads) state = 'verified';
        else {
          reason = `the game did not read the picture for ${c.model}: it still has that canvas's own texture in memory`;
          if (tries < 2) { await canvas.delete(); fs.writeFileSync(tagFile(c.key), 'not shown'); }
        }
      }
      return { entity: canvas, at: at.map(v => round(v, 2)), headingDeg: round((heading % 360 + 360) % 360, 1), widthM: round(c.widthM * by, 2), heightM: round(c.heightM * by, 2), ...(wall ? { wall } : {}), picture: nameOf(spec), carrier: c.model, reads, state, ...(state === 'verified' ? {} : { reason }) };
    },
    async list() {
      const now = await loaded(), busy = new Set(now.map(t => t.key));
      return { pictures: now.map(t => ({ key: t.key, carrier: CARRIER_NAMES.get(t.key) ?? null, reads: t.reads, ageS: t.ageS })), free: Object.fromEntries([...Object.entries(POOL), ['canvases', CANVASES]].map(([k, l]) => [k, l.filter(c => !busy.has(c.key)).length])) };
    },
    async free(...args) {
      const what = oneOrAll(args, 'picture.free', 'a picture (picture.list() has them)', GtaError);
      if (what === undefined) return await op('texture.unswap', { all: true });
      const name = what?.carrier ?? what, key = what?.key ?? [...CARRIER_NAMES].find(([, m]) => m === name)?.[0] ?? what;
      return await op('texture.unswap', { key: String(key) });
    },
  };
  return { globals: { picture }, into: { Entity: {
    async setPicture(what, opts = {}) {
      const known = ['shader', 'slot', 'size', 'fit'], extra = Object.keys(opts).filter(k => !known.includes(k));
      if (extra.length) throw new GtaError(`entity.setPicture: unknown option ${extra.join(', ')}. Allowed: ${known.join(', ')}.`);
      await handleOf(this);
      return await show(this, readPicture(what, opts, GtaError), { shader: opts.shader, slot: opts.slot, size: opts.size ?? 1024 });
    },
  } } };
}

export const checks = [
  { name: 'an exact colour on one crate, the other keeps its own', in: ['game'], changes: true, code: 'const p = await me.pos(); const a = await spawn.model("prop_am_con_crate_01a", { at: [p[0] + 3, p[1], p[2]] }); const b = await spawn.model("prop_am_con_crate_01a", { at: [p[0] + 5, p[1], p[2]] }); try { const before = (await b.materials({ params: false })).shaders.map(s => s.textures?.[0]?.texObj).join(); const r = await a.setPicture("#3FA7D6"); const after = (await b.materials({ params: false })).shaders.map(s => s.textures?.[0]?.texObj).join(); const again = Date.now(); const s = await b.setPicture("#3FA7D6"); log(r, s.carrier, Date.now() - again, "ms again"); return r.state === "verified" && r.shaders >= 1 && before === after && s.state === "verified" && s.carrier === r.carrier } finally { await a.delete(); await b.delete() }' },
  { name: 'words hung in the open', in: ['game'], changes: true, code: 'const p = await me.pos(); const r = await picture.hang({ text: "GRAND OPENING", color: "#FFFFFF", background: "#C2185B" }, { at: [p[0] + 3, p[1], p[2] + 1] }); try { log(r); return r.state === "verified" } finally { await r.entity.delete() }' },
  { name: 'words on a wall: refused where there is none, then hung flat on one that is built there and seen in the picture', in: ['game'], changes: true, image: true, timeoutS: 90, code: `
const p = await me.pos(), h0 = await me.heading(), dir = (await capture.status()).outDir, spec = { text: "OPEN LATE", color: "#FFFFFF", background: "#8E24AA" }, was = await game.weather(), clock = await game.clock();
const stamp = Date.now(); let open = null, wall = null, r = null, refused = null;
try {
  // Negative control: a direction in which nothing stands within 17 m. There it has to be refused.
  for (let h = 0; h < 360 && open === null; h += 30) { const a = h * Math.PI / 180, e = [p[0], p[1], p[2] + 0.6]; const hits = await Promise.all([-0.25, 0, 0.25].map(k => world.raycast(e, [e[0] - Math.sin(a + k) * 17, e[1] + Math.cos(a + k) * 17, e[2]], { flags: 'map,objects', ignore: me }))); if (hits.every(x => !x.hit)) open = h; }
  if (open === null) { log('every direction here is built up: no place for this check'); return false; }
  await me.setHeading(open); await sleep(400);
  try { r = await picture.hang(spec, { widthM: 2 }); } catch (e) { refused = e.message; }
  if (r) { log('hung without a wall', r.at, r.wall); return false; }
  const a = open * Math.PI / 180, f = [-Math.sin(a), Math.cos(a)];
  wall = await spawn.model('prefab_am_wall_partition_04a', { at: [p[0] + f[0] * 5, p[1] + f[1] * 5, p[2] - 1], heading: open }); await wall.setHeading(open); await wall.freeze(true); await sleep(800);
  r = await picture.hang(spec, { widthM: 2 });
  // Flat on it: from the middle of the picture into the wall it is a few centimetres, and the wall is the one built here.
  const n = [-Math.sin(r.headingDeg * Math.PI / 180), Math.cos(r.headingDeg * Math.PI / 180)], back = await world.raycast([r.at[0] + n[0] * 0.5, r.at[1] + n[1] * 0.5, r.at[2]], [r.at[0] - n[0] * 0.5, r.at[1] - n[1] * 0.5, r.at[2]], { flags: 'map,objects', ignore: r.entity });
  // Seen square on from three metres, under a cloudy noon sky, in the box of the picture itself and not of the wall round it.
  await game.weather('OVERCAST', { freeze: true }); await game.setClock(12, 0); await cam.steady({ timeout: 10 }); await cam.set({ pos: [r.at[0] + n[0] * 3, r.at[1] + n[1] * 3, r.at[2]], target: r.at, fov: 50 }); await sleep(1000);
  const box = (await spatial.inShot([r.entity], { occlusion: false }))[0].screenBox, pic = await shot({ format: 'png', maxWidth: 960, overlay: false, fresh: true, save: dir + '/check-wall-' + stamp + '.png' }), seen = vision.colourIn(pic, box, '#8E24AA').fraction;
  await r.entity.delete(); await sleep(300); const without = vision.colourIn(await shot({ format: 'png', maxWidth: 960, overlay: false, fresh: true, attach: false, save: dir + '/check-wall-' + stamp + '-gone.png' }), box, '#8E24AA').fraction;
  log(refused, { ...r, entity: r.entity.handle }, 'wall', wall.handle, 'heading of the wall', await wall.heading(), 'gap', back.hit && +(back.distanceM - 0.5).toFixed(3), 'purple in its box', seen, 'and with the picture gone', without);
  return /no wall/.test(refused) && r.state === 'verified' && r.wall.entity === wall.handle && r.wall.behindAll === true && back.hit && Math.abs(back.distanceM - 0.5) < 0.12 && seen > 0.3 && without < 0.05;
} finally { await cam.release().catch(() => {}); await game.weather(was.name).catch(() => {}); await game.setClock(clock.hours, clock.minutes).catch(() => {}); try { await r?.entity.delete(); } catch {} await wall?.delete(); await me.setHeading(h0); }` },
  { name: 'a picture that is none is refused', code: 'let n = 0; for (const x of [null, {}, { file: "C:/nothing/here.png" }, { txt: "a" }]) try { await me.setPicture(x) } catch { n++ } return n === 4' },
];
