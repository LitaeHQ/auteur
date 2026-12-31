// What the check of a cut film calls wrong, and what it leaves alone; and the colours of a grade. On numbers alone: what the
// cutting table measures in real clips is in cut-film.test.mjs.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judgePictures, judgeSound, midWord, readWatched } from '../../mcp/lang/cut_check.mjs';
import { graded, lattice, readCube, readGrade } from '../../mcp/lang/cut_grade.mjs';
import { layCut, readCut } from '../../mcp/lang/cut_plan.mjs';

// Rows as the cutting table writes them: { fresh, moved, two, changed, light or fields }.
const packed = rows => Buffer.concat(rows.map(r => {
  const b = Buffer.alloc(151);
  b[0] = r.fresh === false ? 0 : 1; b.writeUInt16LE(Math.round((r.moved ?? 3) * 256), 1); b.writeUInt16LE(Math.round((r.two ?? 4) * 256), 3); b.writeUInt16LE(Math.round((r.changed ?? 0.2) * 65535), 5);
  for (let i = 0; i < 144; i++) b[7 + i] = r.fields ? r.fields(i) : r.light ?? 100;
  return b;
})).toString('base64');
const judge = (rows, o = {}) => judgePictures(readWatched(packed(rows)), { fps: 30, at: 10, what: 'clip 1', ...o });
const times = (n, f) => Array.from({ length: n }, (_, i) => f(i)), still = { moved: 0, two: 0, changed: 0 }, kinds = l => l.map(f => f.kind).join();

test('pictures that are as they should be are left alone', () => {
  assert.deepEqual(judge(times(90, () => ({}))), []);
  assert.deepEqual(judge(times(90, i => ({ light: 60 + i }))), [], 'it gets lighter');
  assert.deepEqual(judge(times(90, i => (i % 2 ? { ...still, fresh: false } : {}))), [], 'slow motion shows each picture twice, and is meant to');
  assert.deepEqual(judge(times(90, i => (i === 40 ? still : {}))), [], 'one lost picture is not seen');
  assert.deepEqual(judge(times(90, i => (i === 40 ? { moved: 60, two: 60 } : {}))), [], 'a cut inside the clip');
  assert.deepEqual(judge(times(90, () => ({ fields: f => (f === 5 ? 90 : 17) }))), [], 'night with one lamp');
  // Measured in recordings of the game: a parked view changes by 0.05 to 0.15 of 255 from picture to picture, and one picture shown twice by up to 0.1.
  const calm = i => ({ moved: 0.06 + 0.03 * Math.sin(i / 4), two: 0.1, changed: 0.0002 });
  assert.deepEqual(judge(times(90, calm)), [], 'a calm scene, in which hardly anything moves');
  assert.deepEqual(judge(times(90, i => (i % 40 === 20 ? { moved: 0.3, changed: 0.01 } : calm(i)))), [], 'a calm scene in which a bird flies by');
  assert.equal(kinds(judge(times(90, i => (i % 3 === 2 ? { moved: 0.05, two: 0.3, changed: 0 } : { moved: 0.28, two: 0.4, changed: 0.009 })))), 'repeated', 'the game at 20 pictures a second');
});
test('frozen, black, jerking and flickering pictures are named with their time in the film', () => {
  const frozen = judge(times(90, i => (i >= 30 && i < 60 ? still : {})));
  assert.equal(kinds(frozen), 'frozen'); assert.match(frozen[0].text, /^clip 1 stands still from 10\.97 s to 12 s/);
  assert.match(judge(times(90, i => (i ? still : {})))[0].text, /does not move at all/);
  assert.match(judge(times(90, i => (i >= 60 ? { light: 16, ...still } : {})))[0].text, /black from 12 s to 13 s/);
  assert.equal(kinds(judge(times(90, i => (i % 3 === 2 ? still : {})))), 'repeated');
  assert.equal(kinds(judge(times(90, i => ({ light: 100 + (i % 2) * 4 })))), 'flicker');
  assert.match(judge(times(90, i => (i === 40 || i === 41 ? { moved: 40, two: i === 41 ? 3 : 40 } : {})))[0].text, /one single picture unlike .* 11\.33 s/);
  assert.match(judge(times(90, i => ({ fields: f => 100 + (f < 10 ? (i % 2) * 12 : 0) })))[0].text, /flickers in 7 % of its picture/);
});
test('sound that breaks off, is silent or too loud, and a word under a cut', () => {
  const db = (n, f) => Uint8Array.from({ length: n }, (_, i) => f(i)), at = { what: 'clip 0', at: 5 };
  assert.deepEqual(judgeSound(db(300, () => 25), at), []);
  assert.deepEqual(judgeSound(db(300, i => (i % 30 < 2 ? 10 : 96)), at), [], 'clicks in silence');
  assert.deepEqual(judgeSound(db(300, i => (i > 200 ? Math.min(100, 25 + (i - 200) * 2) : 25)), at), [], 'it fades');
  assert.match(judgeSound(db(300, i => (i >= 100 && i < 110 ? 100 : 25)), at)[0].text, /a hole in its sound, at 6 s/);
  assert.match(judgeSound(db(300, () => 100), at)[0].text, /nothing is heard/);
  assert.match(judgeSound(db(300, () => 0), { ...at, full: 60 })[0].text, /too loud/);
  assert.equal(midWord(db(100, () => 20), 0.5), true); assert.equal(midWord(db(100, i => (i > 42 && i < 60 ? 60 : 20)), 0.5), false);
});
test('a line that the cut goes through is a mistake, one that lies whole in the clip is not', () => {
  const facts = new Map([['a.mp4', { kind: 'video', seconds: 10, width: 320, height: 180, fpsNum: 30, fpsDen: 1, hasAudio: true, audioSeconds: 10 }]]);
  const said = c => layCut(readCut([{ clip: 'a.mp4', speech: [[2, 4]], ...c }]), facts).faults.map(f => f.text).join('; ');
  assert.equal(said({ from: 1, to: 5 }), ''); assert.equal(said({ from: 5 }), '');
  assert.match(said({ from: 3, to: 6 }), /begins in the middle of a line/); assert.match(said({ from: 1, to: 3.5 }), /ends in the middle of a line: it is spoken until 4 s/);
});

test('a grade that changes nothing changes nothing, and each step does what it is called', () => {
  const t = new Int16Array(new Uint8Array(Buffer.from(lattice({ exposure: 0 }), 'base64')).buffer), at = (y, u, v) => [0, 1, 2].map(k => t[((v / 8 * 33 + u / 8) * 33 + y / 8) * 3 + k] / 64);
  for (const c of [[16, 128, 128], [232, 128, 128], [120, 80, 200]]) at(...c).forEach((x, i) => assert.ok(Math.abs(x - c[i]) < 0.05, `${c} becomes ${at(...c)}`));
  const near = (a, b) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < 0.002, `${a} and not ${b}`));
  near(graded({ saturation: 0 }, [0.9, 0.2, 0.1]), Array(3).fill(0.2126 * 0.9 + 0.7152 * 0.2 + 0.0722 * 0.1));
  near(graded({ exposure: 1 }, [0.2, 0.3, 0.4]), [0.2, 0.3, 0.4].map(v => v * 2 ** (1 / 2.4)));  // twice the light, on a screen of gamma 2.4
  const [r, g, b] = graded({ warmth: 0.5 }, [0.5, 0.5, 0.5]); assert.ok(r > 0.5 && b < 0.5); near([0.2126 * r + 0.7152 * g + 0.0722 * b], [0.5]);
});
test('a .cube table is read as it is written, and a broken one is refused', () => {
  const no = why => { throw Error(why); }, rows = []; for (let b = 0; b < 2; b++) for (let g = 0; g < 2; g++) for (let r = 0; r < 2; r++) rows.push(`${b} ${g} ${r}`);  // red and blue change places
  const cube = readCube(`TITLE "x"\n# a\nLUT_3D_SIZE 2\n${rows.join('\n')}\n`, 'x.cube', no);
  graded({}, [0.8, 0.5, 0.1], cube).forEach((v, i) => assert.ok(Math.abs(v - [0.1, 0.5, 0.8][i]) < 1e-9));
  assert.throws(() => readCube('LUT_3D_SIZE 3\n0 0 0', 'x.cube', no), /no whole \.cube/); assert.throws(() => readGrade({ brightness: 2 }, 'grade', no), /no brightness: it takes exposure/); assert.throws(() => readGrade({ warmth: 3 }, 'grade', no), /from -1 to 1/);
});
