// What is wrong with the pictures and the sound of a film that was put together: pictures that stand still, are black, flicker or
// come twice, sound that breaks off, words that are cut short. The cutting table measures (capture/cut.cpp: watch, levels), here it
// is judged. Only what the film got from its clips counts: a still, a card, slow motion and a fade are meant to be so.
export const KINDS = ['frozen', 'dark', 'flicker', 'repeated', 'sound', 'words'];
const FIELDS = 144, ROW = 7 + FIELDS, s2 = v => `${Math.round(v * 100) / 100} s`;

// The measurements of one clip: a row a picture of the film.
export function readWatched(text) {
  const b = Buffer.from(text ?? '', 'base64'), out = [];
  for (let at = 0; at + ROW <= b.length; at += ROW) {
    const fields = b.subarray(at + 7, at + ROW);
    let sum = 0, top = 0;
    for (const v of fields) { sum += v; if (v > top) top = v; }
    out.push({ fresh: b[at] === 1, moved: b.readUInt16LE(at + 1) / 256, two: b.readUInt16LE(at + 3) / 256, changed: b.readUInt16LE(at + 5) / 65535, light: sum / FIELDS, top, fields });
  }
  return out;
}
// Stretches of rows for which f holds, as [first, last].
function stretches(rows, f) { const out = []; rows.forEach((r, i) => { if (!f(r, i)) return; const l = out.at(-1); if (l && l[1] === i - 1) l[1] = i; else out.push([i, i]); }); return out; }
// How many of these moments lie in the fullest second, and where it begins.
function fullest(at, fps) { let best = 0, from = 0, a = 0; at.forEach((v, b) => { while (v - at[a] >= fps) a++; if (b - a + 1 > best) best = b - a + 1, from = at[a]; }); return [best, from]; }

// rows: readWatched; at: the second of the film where the clip begins. -> [{ kind, text }]
export function judgePictures(rows, { fps, at = 0, what }) {
  const out = [], n = rows.length, when = i => s2(at + i / fps), say = (kind, text) => out.push({ kind, text: `${what} ${text}` });
  if (n < 3) return out;
  const dark = stretches(rows, r => r.light < 22 && r.top < 40).filter(([a, b]) => b - a + 1 >= 0.4 * fps);
  for (const [a, b] of dark.slice(0, 3)) say('dark', a === 0 && b === n - 1 ? 'is black from beginning to end' : `is black from ${when(a)} to ${when(b + 1)} of the film`);
  const black = i => dark.some(([a, b]) => i >= a && i <= b);
  // The same picture again although the file had a new one. In a calm scene as little changes from each picture to the next, evenly:
  // only what moves far less than the pictures around it stands still.
  const same = r => r.fresh && r.moved < 0.15 && r.changed < 0.0005;
  const most70 = (a, b) => { const l = rows.slice(Math.max(1, a), Math.max(1, b)).filter(r => r.fresh).map(r => r.moved).sort((x, y) => x - y); return l.length ? l[Math.floor(l.length * 0.7)] : 0; };
  const near = Math.round(fps / 2), calm = (a, b, moved) => moved > (a <= 1 && b >= n - 1 ? 0.02 : 0.3 * Math.max(most70(a - near, a), most70(b + 1, b + 1 + near)));
  const frozen = stretches(rows, (r, i) => i > 0 && !black(i) && (same(r) || !r.fresh)).filter(([a, b]) => b - a + 1 >= 0.5 * fps && rows.slice(a, b + 1).filter(same).length >= 0.2 * fps && !calm(a, b, most70(a, b + 1)));
  for (const [a, b] of frozen.slice(0, 3)) say('frozen', a <= 1 && b === n - 1 ? 'does not move at all: it is one picture from beginning to end' : `stands still from ${when(a - 1)} to ${when(b + 1)} of the film, while the clip goes on`);
  const stands = i => frozen.some(([a, b]) => i >= a && i <= b);
  const again = rows.flatMap((r, i) => (i > 0 && same(r) && r.moved < 0.3 * most70(i - 5, i + 6) && !stands(i) && !black(i) ? [i] : [])), [most, from] = fullest(again, fps), fresh = rows.filter(r => r.fresh).length;
  if (most >= 4) say('repeated', `jerks: ${again.length} of its ${fresh} pictures show the one before once more, ${most} of them in the second from ${when(from)} on. It was recorded more slowly than its ${Math.round(fps)} pictures a second`);
  // One picture unlike both neighbours, which are like each other.
  const odd = rows.flatMap((r, i) => { const next = rows[i + 1]; return i > 0 && next?.fresh && r.fresh && Math.min(r.moved, next.moved) > 6 && next.two < 0.35 * Math.min(r.moved, next.moved) ? [i] : []; });
  // Brightness that goes up and down from picture to picture: in all of it, or in some of its fields.
  const seen = rows.map((r, i) => i).filter(i => i === 0 || rows[i].fresh);
  const turns = (value, least) => seen.filter((i, k) => { if (!k || k === seen.length - 1) return false; const a = value(rows[i]) - value(rows[seen[k - 1]]), b = value(rows[seen[k + 1]]) - value(rows[i]); return a * b < 0 && Math.min(Math.abs(a), Math.abs(b)) > least; });
  const whole = fullest(turns(r => r.light, 1.5), fps);
  if (whole[0] >= 5) say('flicker', `flickers: its brightness goes up and down ${whole[0]} times in the second from ${when(whole[1])} on`);
  else if (odd.length) say('flicker', `has ${odd.length > 1 ? `${odd.length} single pictures` : 'one single picture'} unlike the ones beside ${odd.length > 1 ? 'them' : 'it'}, at ${odd.slice(0, 4).map(when).join(', ')} of the film`);
  else {
    const parts = Array.from({ length: FIELDS }, (_, f) => fullest(turns(r => r.fields[f], 5), fps)).filter(([k]) => k >= 5);
    if (parts.length >= 5) say('flicker', `flickers in ${Math.round(parts.length / FIELDS * 100)} % of its picture in the second from ${when(parts[0][1])} on`);
  }
  return out;
}

// db: how far the loudest sample of each hundredth of a second lies below full scale (bytes); full: how many stood at it.
export function judgeSound(db, { full = 0, at = 0, speed = 1, what }) {
  const out = [], n = db.length, say = text => out.push({ kind: 'sound', text: `${what} ${text}` });
  if (!n) return out;
  const silent = v => v >= 80;
  if (db.every(silent)) { say('has a sound track in which nothing is heard'); return out; }
  // Quiet clips have silence in them; a hole is one in the middle of sound, and rare.
  if (db.filter(silent).length < 0.2 * n) {
    const holes = stretches([...db], silent).filter(([a, b]) => b - a + 1 >= 3 && b - a + 1 <= 200 && a >= 3 && b < n - 3 && Math.min(...db.subarray(a - 3, a)) < 45 && Math.min(...db.subarray(b + 1, b + 4)) < 45);
    if (holes.length) say(`has ${holes.length > 1 ? `${holes.length} holes` : 'a hole'} in its sound, at ${holes.slice(0, 4).map(([a]) => s2(at + a / 100 / speed)).join(', ')} of the film`);
  }
  if (full >= 5 && full > 0.01 * n) say(`was recorded too loud: its sound is cut off at full scale in ${Math.round(full / n * 100)} % of it`);
  return out;
}
// Whether somebody is in the middle of a word at a moment: it is as loud as speech right before and right after it.
// db begins `before` seconds ahead of that moment.
export function midWord(db, before) {
  const i = Math.round(before * 100), loud = [...db].sort((a, b) => a - b)[Math.floor(db.length * 0.1)], middle = l => [...l].sort((a, b) => a - b)[l.length >> 1];
  const l = db.subarray(Math.max(0, i - 6), i), r = db.subarray(i, i + 6);
  return l.length >= 5 && r.length >= 5 && loud < 50 && middle(l) < loud + 12 && middle(r) < loud + 12;
}
