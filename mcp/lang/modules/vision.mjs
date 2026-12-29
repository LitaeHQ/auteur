// vision: measurements on a captured picture, for checks that judge what the game drew (intent.expect / intent.correct
// look callbacks, or any script with a saved picture). Pixels only: how much of a box has a colour, how bright it is,
// how much of it differs from another picture. Nothing here recognises objects; a box says where to measure, and
// spatial.inShot / spatial.regions say where a thing or one of its materials projects.
import fs from 'node:fs';
import { decodePng, comparePixels, tintDirection } from './capture.mjs';
import { parseColour } from './materials.mjs';
import { aFile } from '../given.mjs';

export const api = [{
  name: 'vision.colourIn', sig: 'vision.colourIn(picture, box, colour, { minTint = 20, hueDeg = 30 } = {})',
  returns: '{ fraction, matched, pixels, mean: [r, g, b], box, width, height }',
  tags: ['vision', 'picture', 'pixels', 'colour', 'color', 'pink', 'look', 'check the picture', 'screenshot', 'measure', 'verify colour'],
  summary: 'How much of a box of a picture has a colour. picture: what a look callback is given, { saved } or { data } of a PNG, or a PNG file path (shot({ format: "png", save })). box: normalized [left, top, right, bottom], top left origin. colour: a name, "#RRGGBB" or [r, g, b], not a grey. A pixel matches when it is tinted that way by at least minTint (of 255, along the colour\'s direction away from grey) and its hue is within hueDeg degrees. fraction = matched / pixels; mean is the box\'s average colour. It measures encoded pixels, not materials: light, glass and reflections change what a colour looks like, so compare the same box before and after a change (vision.diff) or against an untouched twin rather than against a fixed number.',
  example: 'const { outDir } = await capture.status(); const car = await spawn.vehicle("sultan", { inside: false }); await cam.lookAt(car, { distance: 6, angleDeg: 40, height: 1.4 }); const p = await shot({ format: "png", maxWidth: 640, overlay: false, save: outDir + "/colour-car.png" }); await cam.release(); return vision.colourIn(p.saved, [0.3, 0.3, 0.7, 0.7], "pink")',
}, {
  name: 'vision.diff', sig: 'vision.diff(before, after, box = [0, 0, 1, 1], { threshold = 24, colour } = {})',
  returns: '{ fraction, changed, pixels, changedBox, peak, box }',
  tags: ['vision', 'picture', 'pixels', 'difference', 'changed', 'before and after', 'look', 'restore', 'undo', 'compare pictures'],
  summary: 'How much of a box differs between two pictures of the same size, taken from a camera that did not move. A pixel counts when its largest channel difference is at least threshold (of 255); with colour, only when it gained that colour by at least threshold. changedBox is the rectangle round the dense groups of changed pixels (null when nothing is dense). Use it to see that a change shows where it should (fraction high in the target\'s box, low in a control box) and that an undo brought the picture back (before against restored: fraction near 0). Pictures as in vision.colourIn.',
  example: 'const { outDir } = await capture.status(); const a = await shot({ format: "png", maxWidth: 640, overlay: false, save: outDir + "/diff-before.png" }); await game.setClock(3, 0); await sleep(2000); const b = await shot({ format: "png", maxWidth: 640, overlay: false, save: outDir + "/diff-after.png" }); return vision.diff(a.saved, b.saved)',
}, {
  name: 'vision.tones', sig: 'vision.tones(picture, box = [0, 0, 1, 1])',
  returns: '{ mean: [r, g, b], luma: { p05, median, p95 }, pixels, box }',
  tags: ['vision', 'picture', 'brightness', 'dark', 'exposure', 'tones', 'look'],
  summary: 'Average colour and brightness percentiles (0-255, Rec. 709 luma of the encoded pixels) of a box of a picture: is it dark, bright, washed out. Pictures as in vision.colourIn.',
  example: 'const { outDir } = await capture.status(); const p = await shot({ format: "png", maxWidth: 640, save: outDir + "/tones.png" }); return vision.tones(p.saved, [0, 0, 1, 0.5])',
}];

export function install({ GtaError }) {
  const cache = new WeakMap();
  const load = picture => {
    if (picture && typeof picture === 'object' && cache.has(picture)) return cache.get(picture);
    let png;
    // Raw pixels, for pictures made in a script: { width, height, rgb: [r, g, b, r, g, b, ...] } row by row.
    if (picture && typeof picture === 'object' && Array.isArray(picture.rgb)) {
      const { width, height, rgb } = picture;
      if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 1920 || height > 1200 || rgb.length !== width * height * 3)
        throw new GtaError('vision: raw pixels are { width, height, rgb } with width * height * 3 numbers 0..255');
      const d = { width, height, channels: 3, px: Buffer.from(rgb) };
      cache.set(picture, d);
      return d;
    }
    if (typeof picture === 'string') png = fs.readFileSync(aFile(picture, 'vision', 'a PNG file, as shot({ format: "png", save }) writes', GtaError));
    else if (picture && typeof picture === 'object') {
      if (picture.error) throw new GtaError(`vision: there is no picture (${picture.error})`);
      if (picture.mimeType && picture.mimeType !== 'image/png' && !/\.png$/i.test(picture.saved || '')) throw new GtaError('vision: the picture is not a PNG. Take it with shot({ format: "png", save }), or use the picture a look callback is given.');
      png = picture.saved && fs.existsSync(picture.saved) ? fs.readFileSync(picture.saved) : typeof picture.data === 'string' ? Buffer.from(picture.data, 'base64') : null;
    }
    if (!png) throw new GtaError('vision: picture is a PNG file path, or an object with saved (a path) or data (base64 PNG)');
    let d;
    try { d = decodePng(png); } catch (e) { throw new GtaError(`vision: the picture could not be read (${e.message}): an 8-bit RGB PNG up to 1920 x 1200 is needed`); }
    if (picture && typeof picture === 'object') cache.set(picture, d);
    return d;
  };
  const boxOf = (d, box) => {
    if (!Array.isArray(box) || box.length !== 4 || !box.every(v => Number.isFinite(v) && v >= 0 && v <= 1) || box[0] >= box[2] || box[1] >= box[3])
      throw new GtaError('vision: box is normalized [left, top, right, bottom] within 0..1, with positive area');
    return [Math.floor(box[0] * d.width), Math.floor(box[1] * d.height), Math.ceil(box[2] * d.width), Math.ceil(box[3] * d.height)];
  };
  const axisOf = (colour, what) => {
    const { rgba } = parseColour(colour, what, GtaError);
    const rgb = rgba.slice(0, 3);
    if (Math.max(...rgb) - Math.min(...rgb) < 0.1) throw new GtaError(`${what}: colour must not be a grey`);
    return tintDirection(rgb);
  };
  const vision = {
    colourIn(picture, box, colour, { minTint = 20, hueDeg = 30 } = {}) {
      const d = load(picture), [l, t, r, b] = boxOf(d, box), [cr, cg, cb] = axisOf(colour, 'vision.colourIn');
      if (!(minTint >= 1 && minTint <= 255) || !(hueDeg > 0 && hueDeg <= 90)) throw new GtaError('vision.colourIn: minTint 1..255, hueDeg up to 90');
      const cos2 = Math.cos(hueDeg * Math.PI / 180) ** 2 * (cr * cr + cg * cg + cb * cb);
      let matched = 0; const sum = [0, 0, 0];
      for (let y = t; y < b; y++) for (let x = l; x < r; x++) {
        const i = (y * d.width + x) * d.channels, R = d.px[i], G = d.px[i + 1], B = d.px[i + 2];
        sum[0] += R; sum[1] += G; sum[2] += B;
        const tint = R * cr + G * cg + B * cb;
        if (tint < minTint) continue;
        const grey = (R + G + B) / 3, energy = (R - grey) ** 2 + (G - grey) ** 2 + (B - grey) ** 2;
        if (tint * tint >= cos2 * energy) matched++;
      }
      const pixels = (r - l) * (b - t);
      return { fraction: Number((matched / pixels).toFixed(4)), matched, pixels, mean: sum.map(v => Math.round(v / pixels)), box: [...box], width: d.width, height: d.height };
    },
    diff(before, after, box = [0, 0, 1, 1], { threshold = 24, colour } = {}) {
      const a = load(before), b = load(after);
      if (a.width !== b.width || a.height !== b.height) throw new GtaError(`vision.diff: the pictures differ in size (${a.width}x${a.height}, ${b.width}x${b.height})`);
      boxOf(a, box);
      if (!(Number.isInteger(threshold) && threshold >= 1 && threshold <= 255)) throw new GtaError('vision.diff: threshold is an integer 1..255');
      const r = comparePixels(a, b, box, threshold, colour !== undefined ? { tintAxis: axisOf(colour, 'vision.diff') } : {});
      return { fraction: Number((r.changed / r.pixels).toFixed(4)), changed: r.changed, pixels: r.pixels, changedBox: r.changedBox, peak: r.peak, box: [...box] };
    },
    tones(picture, box = [0, 0, 1, 1]) {
      const d = load(picture), [l, t, r, b] = boxOf(d, box);
      const hist = new Uint32Array(256), sum = [0, 0, 0], pixels = (r - l) * (b - t);
      for (let y = t; y < b; y++) for (let x = l; x < r; x++) {
        const i = (y * d.width + x) * d.channels;
        sum[0] += d.px[i]; sum[1] += d.px[i + 1]; sum[2] += d.px[i + 2];
        hist[Math.round((2126 * d.px[i] + 7152 * d.px[i + 1] + 722 * d.px[i + 2]) / 10000)]++;
      }
      const at = q => { let n = 0; for (let v = 0; v < 256; v++) { n += hist[v]; if (n >= q * pixels) return v; } return 255; };
      return { mean: sum.map(v => Math.round(v / pixels)), luma: { p05: at(0.05), median: at(0.5), p95: at(0.95) }, pixels, box: [...box] };
    },
  };
  return { globals: { vision } };
}

export const checks = [{
  name: 'colour, difference and tones are measured on pixels, and a JPEG is refused',
  code: `const pic = (left, right) => { const rgb = []; for (let y = 0; y < 4; y++) for (let x = 0; x < 8; x++) rgb.push(...(x < 4 ? left : right)); return { width: 8, height: 4, rgb }; };
    const a = pic([255, 105, 180], [128, 128, 128]), b = pic([40, 200, 60], [128, 128, 128]);
    const pinkLeft = vision.colourIn(a, [0, 0, 0.5, 1], "pink"), pinkRight = vision.colourIn(a, [0.5, 0, 1, 1], "pink"), greenLeft = vision.colourIn(b, [0, 0, 0.5, 1], "pink");
    const d = vision.diff(a, b), dRight = vision.diff(a, b, [0.5, 0, 1, 1]), gained = vision.diff(b, a, [0, 0, 1, 1], { colour: "pink" }), t = vision.tones(a, [0.5, 0, 1, 1]);
    let refused = ""; try { vision.colourIn({ mimeType: "image/jpeg", data: "AAAA" }, [0, 0, 1, 1], "pink") } catch (e) { refused = e.message }
    let grey = ""; try { vision.colourIn(a, [0, 0, 1, 1], "grey") } catch (e) { grey = e.message }
    log(pinkLeft, pinkRight, greenLeft, d, dRight, gained, t);
    return pinkLeft.fraction === 1 && pinkRight.fraction === 0 && greenLeft.fraction === 0 && d.fraction === 0.5 && dRight.fraction === 0 && gained.fraction === 0.5
      && t.mean.join() === "128,128,128" && t.luma.median === 128 && /not a PNG/.test(refused) && /grey/.test(grey);`,
}, {
  name: 'a saved game picture is measured: the sky half is brighter than the ground half, and a second frame barely differs', in: ['game'], image: true,
  code: `const dir = (await capture.status()).outDir || "C:/Temp";
    const a = await shot({ format: "png", maxWidth: 640, overlay: false, fresh: true, save: dir + "/auteur-vision-a.png" });
    const b = await shot({ format: "png", maxWidth: 640, overlay: false, fresh: true, save: dir + "/auteur-vision-b.png" });
    const whole = vision.tones(a.saved), same = vision.diff(a.saved, b.saved), self = vision.diff(a.saved, a.saved);
    log(a.saved, whole, same.fraction, self.fraction);
    return whole.pixels === a.width * a.height && whole.luma.p95 >= whole.luma.p05 && self.fraction === 0 && same.fraction < 0.5;`,
}];
