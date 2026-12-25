// Reads a picture with HDR values back as light: the PNG that shot({ hdr }) keeps, 16 bits a colour, PQ over BT.2020, said
// so by its cICP chunk. Its arithmetic is its own, so that it can disagree with the helper that wrote the file.
import fs from 'node:fs';
import zlib from 'node:zlib';

// SMPTE ST 2084, e from 0 to 1.
export function pqToNits(e) {
  const p = Math.min(1, Math.max(0, e)) ** (32 / 2523);
  return 10000 * (Math.max(p - 107 / 128, 0) / (2413 / 128 - 2392 / 128 * p)) ** (8192 / 1305);
}
export function nitsToPq(nits) {
  const y = Math.min(1, Math.max(0, nits / 10000)) ** (1305 / 8192);
  return ((107 / 128 + 2413 / 128 * y) / (1 + 2392 / 128 * y)) ** (2523 / 32);
}

// { width, height, cicp, px: Uint16Array of r g b }
export function readHdrPng(bytes) {
  const b = Buffer.isBuffer(bytes) ? bytes : fs.readFileSync(bytes);
  if (b.length < 45 || b.readUInt32BE(0) !== 0x89504E47) throw new Error('this is no PNG');
  let head = null, cicp = null;
  const data = [];
  for (let i = 8; i + 12 <= b.length;) {
    const n = b.readUInt32BE(i), kind = b.toString('latin1', i + 4, i + 8), d = b.subarray(i + 8, i + 8 + n);
    if (kind === 'IHDR') head = { width: d.readUInt32BE(0), height: d.readUInt32BE(4), depth: d[8], colour: d[9], interlace: d[12] };
    else if (kind === 'cICP') cicp = [...d];
    else if (kind === 'IDAT') data.push(d);
    i += n + 12;
  }
  if (!head || head.depth !== 16 || head.colour !== 2 || head.interlace) throw new Error('this PNG has not 16 bits a colour in RGB: shot({ hdr: true }) makes the kind that is read here');
  if (!cicp || cicp[0] !== 9 || cicp[1] !== 16) throw new Error('this PNG does not say that it is PQ over BT.2020 (its cICP chunk), so its values are no nits');
  const { width, height } = head, row = width * 6, raw = zlib.inflateSync(Buffer.concat(data));
  if (raw.length < (row + 1) * height) throw new Error('this PNG is cut off');
  let prev = new Uint8Array(row);
  const px = new Uint16Array(width * height * 3);
  for (let y = 0; y < height; y++) {
    const kind = raw[y * (row + 1)], line = raw.subarray(y * (row + 1) + 1, (y + 1) * (row + 1));
    for (let x = 0; x < row; x++) {
      const a = x >= 6 ? line[x - 6] : 0, up = prev[x], c = x >= 6 ? prev[x - 6] : 0;
      let add = 0;
      if (kind === 1) add = a;
      else if (kind === 2) add = up;
      else if (kind === 3) add = (a + up) >> 1;
      else if (kind === 4) { const p = a + up - c, pa = Math.abs(p - a), pb = Math.abs(p - up), pc = Math.abs(p - c); add = pa <= pb && pa <= pc ? a : pb <= pc ? up : c; }
      line[x] = line[x] + add;
    }
    for (let x = 0; x < width * 3; x++) px[y * width * 3 + x] = line[x * 2] << 8 | line[x * 2 + 1];
    prev = line;
  }
  return { width, height, cicp, px };
}

// The light in a part of it ([left, top, right, bottom], 0 to 1): a pixel counts by its brightest colour, as MaxCLL does.
export function measureHdr({ width, height, px }, { region = [0, 0, 1, 1], white = 203 } = {}) {
  const [l, t, r, b] = region.map((v, i) => Math.round(v * (i % 2 ? height : width)));
  if (!(r > l && b > t && l >= 0 && t >= 0 && r <= width && b <= height)) throw new Error('region is [left, top, right, bottom] from 0 to 1');
  const above = Math.ceil(nitsToPq(white * 1.004) * 65535);
  let peak = 0, over = 0, at = null, sum = 0;
  for (let y = t; y < b; y++) for (let x = l; x < r; x++) {
    const i = (y * width + x) * 3, m = Math.max(px[i], px[i + 1], px[i + 2]);
    if (m > peak) { peak = m; at = [x, y]; }
    if (m > above) over++;
    sum += pqToNits(m / 65535);
  }
  const n = (r - l) * (b - t), round = (v, k) => Math.round(v * k) / k;
  return { peakNits: round(pqToNits(peak / 65535), 10), meanNits: round(sum / n, 1000), aboveWhite: over / n, pixelsAbove: over, whiteNits: white, brightestAt: at && [round((at[0] + 0.5) / width, 1e4), round((at[1] + 0.5) / height, 1e4)] };
}
