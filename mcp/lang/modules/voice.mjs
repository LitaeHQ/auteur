// Sound in the world: files, any sentence spoken aloud from where a ped stands, and the car radio.
import { tidy } from '../check_tidy.mjs';
import { onOff, onlyNumbers } from '../onoff.mjs';
import { spawn as run } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { placed } from '../mouth.mjs';
import { gameSound, isFile } from '../game-sound.mjs';

const DIR = path.join(os.tmpdir(), 'auteur-voice');
export const MOUTH = 'face@face_human@gen_male@moods@layering';
const making = new Map();
// The text goes in through stdin, never into the command: it is anyone's sentence.
const SCRIPT = `$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Speech; $in=[Console]::In.ReadToEnd() | ConvertFrom-Json; $s=New-Object System.Speech.Synthesis.SpeechSynthesizer; if($in.list){ $s.GetInstalledVoices() | Where-Object Enabled | ForEach-Object { $_.VoiceInfo.Name + '|' + $_.VoiceInfo.Gender + '|' + $_.VoiceInfo.Culture }; exit }; if($in.voice){ $v=$s.GetInstalledVoices() | Where-Object { $_.Enabled -and ($_.VoiceInfo.Name -like ('*'+$in.voice+'*') -or [string]$_.VoiceInfo.Gender -eq $in.voice) } | Select-Object -First 1; if(-not $v){ throw ('no voice ' + $in.voice) }; $s.SelectVoice($v.VoiceInfo.Name) }; $s.Rate=[int]$in.rate; $l=New-Object System.Collections.ArrayList; $s.add_VisemeReached({ param($from,$e) [void]$l.Add([string][int]$e.Viseme + ',' + [string][int]$e.Duration.TotalMilliseconds) }); $s.add_SpeakProgress({ param($from,$e) [void]$l.Add('w' + [string]$e.CharacterPosition + ',' + [string]$e.CharacterCount) }); $s.SetOutputToWaveFile($in.out); $s.Speak([string]$in.text); $s.Dispose(); $l -join ';'`;
function speech(input) {
  return new Promise((resolve, reject) => {
    const p = run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', SCRIPT], { windowsHide: true });
    let out = '', err = '';
    const timer = setTimeout(() => p.kill(), 30000);
    p.stdout.on('data', d => { out += d; });
    p.stderr.on('data', d => { err += d; });
    p.on('error', reject);
    p.on('close', code => { clearTimeout(timer); code === 0 ? resolve(out.trim()) : reject(new Error((err || 'the speech engine stopped').trim().split(/\r?\n/)[0])); });
    p.stdin.end(JSON.stringify(input));
  });
}
function wavSeconds(file) {
  const b = fs.readFileSync(file);
  if (b.length < 44 || b.toString('latin1', 0, 4) !== 'RIFF') return null;
  const rate = b.readUInt32LE(28);
  for (let at = 12; at + 8 <= b.length;) {
    const size = b.readUInt32LE(at + 4);
    if (b.toString('latin1', at, at + 4) === 'data') return Math.min(size, b.length - at - 8) / rate;
    at += 8 + size + (size & 1);
  }
  return null;
}

// What each station plays, in the words people ask with. The game's files hold the songs of a station and no genre.
const MUSIC = {
  radio_vcrr: 'rap, hip hop, trap', radio_dirty_south_classics: 'old school rap, hip hop, southern rap', radio_honey_fm: 'r&b, rnb, soul, slow jams',
  radio_la_ola: 'latin, salsa, classic latin', radio_cocoteo_fm: 'latin, reggaeton, dembow, bachata, merengue', radio_afrobank_fm: 'afrobeats, african, amapiano',
  radio_back_country: 'country', radio_the_chamber: 'metal, heavy metal', radio_v_rock: 'rock, hard rock', radio_circoloco: 'house, techno, electronic, dance, edm',
  radio_stockyard_fm: 'indie, alternative, electronic, dance', radio_flash_fm: 'pop, dance pop', radio_vice_city_fm: '80s, eighties, pop, oldies', radio_emotion: 'love songs, ballads, soft rock, romantic',
  radio_gloriana_blues: 'blues', radio_leonida_jazz_radio: 'jazz', radio_symphony_fm: 'classical, orchestra, opera', radio_kaleidoscope_fm: 'covers in other languages, world',
  radio_on_u: 'reggae, dub', radio_wwfm: 'world, eclectic, jazz, soul', radio_wktt: 'talk, news', radio_the_wipe: 'talk',
};

// A sentence as a WAV, made once: also for a shot, which has to have it before it begins (shot_takes.mjs).
export async function sentence(text, { voice, fallback, rate = 0, GtaError = Error } = {}) {
  const v = voice ?? fallback ?? 'male';
  fs.mkdirSync(DIR, { recursive: true });
  const file = path.join(DIR, `${crypto.createHash('sha1').update(JSON.stringify([text, v, rate])).digest('hex').slice(0, 20)}.wav`);
  const made = async () => {
    const part = `${file}.${process.pid}.part`;
    const make = async who => await speech({ text, ...(who ? { voice: who } : {}), rate: Math.max(-10, Math.min(10, Math.round(rate))), out: part });
    let named;
    try { named = await make(v); } catch (e) { if (voice !== undefined) throw new GtaError(`ped.say: ${e.message}. sound.voices() lists the voices of this PC.`); named = await make(); }
    // The mouth shapes the voice named, for lips that match the words (mouth.mjs).
    const long = wavSeconds(part), said = named.split(';').filter(Boolean), shapes = placed(said.filter(x => x[0] !== 'w').map(x => x.split(',').map(Number)), long);
    // The voice names a word right before the first shape of it, so a word begins where that shape does.
    const words = []; let k = 0;
    for (const x of said) if (x[0] === 'w') { const [at, n] = x.slice(1).split(',').map(Number); words.push({ word: text.slice(at, at + n), at: shapes[k]?.[0] ?? long, first: k }); } else k++;
    words.forEach((w, i) => { let to = words[i + 1]?.first ?? shapes.length; while (to > w.first + 1 && !shapes[to - 1][1]) to--; const l = shapes[to - 1]; w.to = l ? l[0] + l[2] : long; delete w.first; });
    fs.writeFileSync(file + '.lips.json', JSON.stringify({ seconds: long, shapes, words }));
    try { fs.renameSync(part, file); } catch (e) { fs.rmSync(part, { force: true }); if (!fs.existsSync(file)) throw e; }  // an older one that plays now is the same sound
  };
  const wordsOf = () => { try { return JSON.parse(fs.readFileSync(file + '.lips.json', 'utf8')).words ?? null; } catch { return null; } };
  // Several people can say the same line at once: it is made one time.
  if (making.has(file)) await making.get(file);
  else if (!fs.existsSync(file) || !wordsOf()) { making.set(file, made()); try { await making.get(file); } finally { making.delete(file); } }
  return { file, voice: v, seconds: wavSeconds(file) || text.length / 14, words: fs.existsSync(file + '.lips.json'), when: wordsOf() ?? [] };
}

export const api = [
  { name: 'Ped.say', sig: 'ped.say(text, { voice, rate = 0, volume = 1, range = 30, wait = true, face = true, subtitle = false } = {})', returns: '{ sound, seconds, voice, file, volumeHere, silent?, mouth?, mouthSeconds?, state }', changes: 'sound', tags: ['speak', 'talk', 'voice', 'dialogue', 'say anything', 'text to speech', 'tts', 'own words', 'line', 'narrate'],
    summary: 'Speak any sentence out loud from where the ped is: a Windows voice, placed at the ped\'s head, following them and fading with distance. face moves their lips with the words, in step with the sound; where a face cannot be held, with the game\'s own talking animation (mouthSeconds: for how long their lips really moved, measured while it waits; much less than the sentence is state "partial", as the game leaves a face still now and then. With wait: false it is only started: mouth "started". mouthWhy: why not at all), subtitle shows the text too. voice is "male", "female" or part of a name (sound.voices() lists them); rate -10 to 10. file is the generated WAV: capture.hear(recording, { like: file }) proves it was heard. For the characters\' own recorded lines use ped.speak(cue).',
    example: 'const p = await spawn.ped("a_f_x_aa_activewear_casual_mixed_mid_00", { hold: true }); return await p.say("Nice car. Is it yours?", { voice: "female", subtitle: true })' },
  { name: 'sound.play', sig: 'sound.play(fileOrWords, { at, on: entity, volume = 1, range = 25, loop = false, stay = false } = {})', returns: '{ sound, volumeHere, silent?, state, game?: { sound, seconds, file, without?, others? } }', changes: 'sound', tags: ['music', 'play a file', 'mp3', 'wav', 'sound effect', 'song', 'audio', 'speaker', 'ambience', 'game sound', 'beep', 'bark', 'alarm', 'siren', 'noise of'],
    summary: 'Play a sound in the game: everywhere, at a place, or on an entity it follows. In plain words ("a dog barking") or by a name from sound.find it is one of the game\'s own 68,000 sound effects: game says which it took, without what was asked and is not in its name, others the next best. With a whole path it is a sound file of the user\'s (WAV, MP3, FLAC, M4A, WMA). It is heard from the game\'s camera and fades to nothing range metres away. "verified" means samples were played and the camera is in range; out of range the answer is partial with silent: true. It stops when the script\'s agent disconnects unless stay: true.',
    example: 'const car = (await me.vehicle()) ?? await spawn.vehicle("bogan"); return await sound.play("the beep of a truck in reverse", { on: car, range: 40 })' },
  { name: 'sound.stop', sig: 'sound.stop(sound)  |  sound.set(sound, { volume: number, at })  |  sound.voices()', returns: '{ sound, playing, state }  |  [{ name, gender, language }]', changes: 'sound', tags: ['stop music', 'volume', 'mute', 'quiet', 'voices'], summary: 'Stop a sound, change its volume or place, or list the voices ped.say can use.', example: 'return await sound.voices()' },
  { name: 'sound.output', sig: 'sound.output({ own: true } = {})', returns: '{ from: "windows" | "auteur" | "none" | "unknown", why?, own, playing, silent?, older? }', changes: 'sound', tags: ['no sound', 'headset', 'speakers', 'silent', 'sound device', 'audio device', 'mute', 'output'],
    summary: 'Where the game\'s sound goes (silent true: a game started with AUTEUR_SILENT=on, which nobody hears and recordings do): "windows" is an output of this PC; "auteur" an output of the game\'s own that nobody hears, which it gets when the PC has none and something is recorded or played, so that recordings have sound; "none" is silence, "unknown" that it could not be found out (why says so). A real output is used as soon as Windows has one (sound files need a restart of the game for that). own: false takes the game\'s own away and gives no other, own: true gives it. That holds for everybody connected, so it lasts until the client that asked leaves, and another client\'s own is refused meanwhile. older: the sound part in this game is from before the addon was replaced; restart the game. Nothing in Windows changes.',
    example: 'return await sound.output()' },
  { name: 'radio.now', sig: 'radio.now()  |  radio.tune(station | music)  |  radio.tune(null)  |  radio.stations()', returns: '{ station, name, music?, before?, state }  |  [{ name, music }]', changes: 'radio', tags: ['radio', 'station', 'music', 'car radio', 'change station', 'genre', 'rap', 'hip hop', 'latin', 'rock', 'country', 'jazz', 'reggae', 'talk radio'], summary: 'radio.tune("rap") puts the car on a station that plays that; radio.stations() lists them all with their music. The station the player\'s car radio is on, or put it on another (a name or a hash; null gives the car its own choice back). facts.query("radio") lists the stations. The player must be in a vehicle with a radio.',
    example: 'const all = await facts.query("radio", { limit: 5 }); return { now: await radio.now(), all }' },
];

// The lips of a human face, from the bones between the head and the shoulder: forward of the jaw's joint and below it, near the
// middle; the widest step in height between two of them is the mouth. Answers a function that reads the gap in mm, or null.
const LIPS = { reach: [75, 100], drop: [-60, 5], side: 9 };
async function lipsOf(native, ped) {
  const id = async n => Number(await native.GET_ENTITY_BONE_INDEX_BY_NAME(ped, { joaat: n })), [head, jaw, end] = await Promise.all(['skel_head', 'FB_Jaw', 'skel_r_clavicle'].map(id));
  if (!(head >= 0 && jaw > head && end > jaw && end - head < 250)) return null;
  const at = await native.batch(Array.from({ length: end - head - 1 }, (_, i) => ['GET_WORLD_POSITION_OF_ENTITY_BONE', ped, head + 1 + i])), f = await native.GET_ENTITY_FORWARD_VECTOR(ped), [fx, fy] = Array.isArray(f) ? f : [f.x, f.y], j = at[jaw - head - 1];
  const front = at.map((b, i) => { const [a, c, u] = b.map((q, k) => (q - j[k]) * 1000); return { i: head + 1 + i, f: a * fx + c * fy, l: c * fx - a * fy, u }; }).filter(b => b.f > LIPS.reach[0] && b.f < LIPS.reach[1] && b.u > LIPS.drop[0] && b.u < LIPS.drop[1]);
  const middle = front.map(b => b.l).sort((a, b) => a - b)[front.length >> 1], lips = front.filter(b => Math.abs(b.l - middle) < LIPS.side).sort((a, b) => a.u - b.u);
  if (lips.length < 4) return null;
  let cut = 1; for (let i = 2; i < lips.length; i++) if (lips[i].u - lips[i - 1].u > lips[cut].u - lips[cut - 1].u) cut = i;
  const calls = lips.map(b => ['GET_WORLD_POSITION_OF_ENTITY_BONE', ped, b.i]), mid = l => [0, 1, 2].map(k => l.reduce((a, v) => a + v[k], 0) / l.length);
  return async () => { const v = await native.batch(calls), a = mid(v.slice(0, cut)), b = mid(v.slice(cut)); return Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * 1000; };
}
// The same for a face that is held: seen from the head bone, so it does not matter how the head is bent. The farthest any bone of the
// front of the face below the eyes is from where it began.
async function heldLips(ped) {
  const first = (await ped.faceBones()).bones, ids = Object.keys(first).filter(i => first[i][1] > 75 && first[i][1] < 110 && first[i][0] < 10);
  if (ids.length < 4) return null;
  return async () => { const { bones } = await ped.faceBones(); return Math.max(...ids.map(i => Math.hypot(...first[i].map((v, k) => v - bones[i][k])))); };
}
export function install({ op, E, handleOf, point, sleep, Entity, calls, call1, GtaError, globals }) {
  const stations = async () => { try { const r = await globals.facts.query('radio', { limit: 60 }); return Array.isArray(r) ? r : r.rows || r.results || []; } catch { return []; } };
  const hashOf = r => { const v = r && (r.hash ?? r.id); return typeof v === 'number' ? v >>> 0 : /^0x/i.test(String(v)) ? Number(v) >>> 0 : null; };
  const named = async h => { if (!h) return null; const r = (await stations()).find(x => hashOf(x) === (Number(h) >>> 0)); return r ? r.name || r.label : null; };
  // Below -50 dB of its own loudness nobody hears a sound: the answer says so instead of "verified".
  const FAINT = 0.003;
  const audible = async r => {
    if (typeof r?.volumeHere !== 'number' || r.sound == null) return r;
    let here = r.volumeHere;
    // The volume at the camera is worked out once a frame: the first samples can come before that.
    if (here < FAINT) { await sleep(120); here = (await op('sound.set', { sound: r.sound }).catch(() => null))?.volumeHere ?? here; }
    return here >= FAINT ? { ...r, volumeHere: here } : { ...r, volumeHere: here, silent: true, state: 'partial', reason: 'silent here: it plays, but the camera is out of its range (range: metres makes it carry further)' };
  };
  const sound = {
    async play(file, { at, on, volume = 1, range = 25, loop = false, stay = false, offset } = {}) {
      if (typeof file !== 'string' || !file.trim()) throw new GtaError('sound.play(what, { on | at }): what is words ("a dog barking"), a name from sound.find, or the whole path of a sound file');
      const own = isFile(file) ? null : await gameSound(file, why => { throw new GtaError(`sound.play: ${why}`); }), full = path.resolve(own?.file ?? file);
      if (!fs.existsSync(full)) throw new GtaError(`sound.play: there is no file ${JSON.stringify(String(file))}. It needs the whole path of a sound file on this computer.`);
      const r = await audible(await op('sound.play', { path: full, volume, range, loop, stay, ...(on ? { entity: await handleOf(on), ...(offset ? { offset } : {}) } : at ? { at: await point(at) } : {}) }, { timeout: 10000 }));
      return own ? { ...r, game: own } : r;
    },
    async stop(s) { return await op('sound.set', { sound: typeof s === 'object' ? s.sound : s, stop: true }); },
    async set(s, { volume, at } = {}) { onlyNumbers({ volume }, ['volume'], 'sound.set', GtaError); return await op('sound.set', { sound: typeof s === 'object' ? s.sound : s, ...(volume !== undefined ? { volume } : {}), ...(at ? { at: await point(at) } : {}) }); },
    async output({ own } = {}) { const { from, why, own: may, playing, silent, ours, older, state } = await op('sound.output', own === undefined ? {} : { own: onOff(own, 'sound.output: own', GtaError) }); return { from, ...(why ? { why } : {}), own: may, playing, ...(silent === undefined ? {} : { silent }), ...(ours ? { ours } : {}), ...(older ? { older } : {}), state }; },
    async voices() { return (await speech({ list: true })).split(/\r?\n/).filter(Boolean).map(l => { const [name, gender, language] = l.split('|'); return { name, gender: gender.toLowerCase(), language }; }); },
  };
  // The station whose music fits the words best: "some latin music", "hip-hop", "rock".
  const playing = async want => {
    const words = want.replace(/hip-hop/g, 'hip hop').replace(/\b(?:some|a|the|music|songs?|station|radio|please)\b/g, ' ').trim().replace(/\s+/g, ' ');
    if (!words) return null;
    const rank = x => { const l = (MUSIC[x.id] ?? '').split(', '), i = l.indexOf(words); return i >= 0 ? i : l.some(g => g.includes(words) || words.split(' ').includes(g)) ? 10 : 99; };
    const [best] = (await stations()).sort((a, b) => rank(a) - rank(b));
    return best && rank(best) < 99 ? best : null;
  };
  const told = async r => { const name = await named(r.station), id = (await stations()).find(x => x.name === name)?.id; return { ...r, name, ...(MUSIC[id] ? { music: MUSIC[id] } : {}) }; };
  return {
    globals: { sound, radio: {
      async now() { const r = await op('radio', {}); return await told(r); },
      async stations() { return (await stations()).filter(x => MUSIC[x.id] || x.onWheel).map(x => ({ name: x.name, music: MUSIC[x.id] ?? null })); },
      async tune(station) {
        let key = station;
        if (typeof station === 'string' && !/^0x/i.test(station)) {
          const want = station.toLowerCase();
          const rec = (await stations()).find(x => String(x.name || x.label || x.id).toLowerCase() === want) || (await stations()).find(x => `${x.name || ''} ${x.label || ''} ${x.id || ''}`.toLowerCase().includes(want)) || await playing(want);
          if (rec && hashOf(rec) !== null) key = hashOf(rec); else if (rec) key = String(rec.id);
          // The game takes any word as a hash and leaves its station for it: a name the list does not have is refused here.
          else { const all = await stations(); if (all.length) throw new GtaError(`radio.tune: no station "${station}". By name or by music: ${[...new Set(all.map(x => (MUSIC[x.id] ?? '').split(', ')[0]).filter(Boolean))].join(', ')}. radio.stations() lists them.`, { fix: 'return await radio.stations()' }); }
        }
        const r = await op('radio', { station: key });
        return await told(r);
      },
    } },
    into: { Ped: {
      async say(text, { voice, rate = 0, volume = 1, range = 30, wait = true, face = true, subtitle = false } = {}) {
        if (typeof text !== 'string' || !text.trim() || text.length > 2000) throw new GtaError('ped.say(text): a sentence of up to 2000 characters.');
        const male = voice === undefined && await call1('IS_PED_MALE', this).catch(() => true);
        const { file, seconds, voice: v } = await sentence(text, { voice, fallback: male ? 'male' : 'female', rate, GtaError });
        // A PC with no sound output: they still speak to the eye (the mouth, a subtitle), and the answer says nothing was heard.
        const s = await sound.play(file, { on: this, offset: [0, 0, 0.7], volume, range }).catch(e => { if (!/no sound can be played/.test(e.message)) throw e; return { sound: null, silent: true, state: 'partial', reason: 'not heard: ' + e.message.replace(/^.*? - /, '') }; });
        const sayBegan = Date.now();
        if (subtitle) await globals.hud?.subtitle(text, { seconds: Math.max(1, Math.min(30, seconds + 0.5)) }).catch(() => {});
        // The mouth: the game's own talking clip (the mouth alone, so a mood stays), again while the sound lasts, then the lips close.
        let mouth = false, mouthWhy, words = false;
        if (face) {
          const show = clip => [['PLAY_FACIAL_ANIM', this, { joaat: clip }, { joaat: MOUTH }]], entity = await handleOf(this);
          // The shapes the voice named, in step with the sound itself (face_hold.mjs). Where that cannot be, the game's own talking clip.
          if (s.sound != null) words = await this.lips(file, { sound: s }).then(r => r.state === 'verified', () => false);
          mouth = words || await (async () => {
            await globals.anim.dictionary(MOUTH, 'load');
            // The face of somebody just made can take over a second to wake on a busy computer: asked once more, then it is said.
            // Rank 10, as the game's speech: it takes the place of an expression. It stands at 1, or the repeats below would be refused.
            const talk = () => op('face.play', { entity, dict: MOUTH, clip: 'gm_talking_01_m', rank: 10, stands: 1 });
            await talk().catch(talk);
            // The clip lasts 3.75 s, but its last second hardly moves the lips: it begins again before that.
            await globals.game.every(2700, show('gm_talking_01_m'), { name: `say:${entity}`, for: seconds * 1000, onStop: show('gm_mouthup_01') });
            return true;
          })().catch(e => { mouthWhy = e.message; return false; });  // an animal, or a face that is covered: they are heard all the same
        }
        // That the face took the clip does not say that the lips move: now and then the game leaves them still. While this waits it
        // looks at them, starts the clip again when they stand still, and says for how long they moved.
        let moved = null;
        if (wait) {
          const until = sayBegan + seconds * 1000, gap = !mouth ? null : words ? await heldLips(this).catch(() => null) : await lipsOf(globals.native, this).catch(() => null);
          if (gap) {
            const seen = [], still = { since: Date.now() }; let last = Date.now(); moved = 0;
            while (Date.now() < until) {
              const mm = await gap().catch(() => null), now = Date.now(); if (mm === null) break;
              seen.push([now, mm]); while (now - seen[0][0] > 600) seen.shift();
              const l = seen.map(q => q[1]), moves = Math.max(...l) - Math.min(...l) > 2.5;
              if (moves) moved += now - last, still.since = now;
              else if (!words && now - still.since > 700) still.since = now, op('face.play', { entity: await handleOf(this), dict: MOUTH, clip: 'gm_talking_02_m', rank: 10, stands: 1 }).catch(() => {});
              last = now; await sleep(40);
            }
            moved = Math.min(seconds, Math.round(moved / 100) / 10);
          }
          await sleep(Math.max(0, until - Date.now()) + 100);
        }
        const short = moved !== null && moved < seconds * 0.7 - 0.3, reasons = [s.reason, short ? `their lips moved for ${moved} of ${Math.round(seconds * 10) / 10} s: the game leaves a face still now and then, and always out of the picture some 20 m off` : ''].filter(Boolean);
        return { sound: s.sound, seconds: Math.round(seconds * 100) / 100, voice: v, file, ...(s.volumeHere !== undefined ? { volumeHere: s.volumeHere } : {}), ...(s.silent ? { silent: true } : {}), ...(s.output ? { output: s.output } : {}),
          ...(face ? { mouth: mouth && (moved === null ? 'started' : moved > 0) } : {}), ...(moved !== null ? { mouthSeconds: moved } : {}), ...(mouthWhy ? { mouthWhy } : {}), state: short && s.state === 'verified' ? 'partial' : s.state, ...(reasons.length ? { reason: reasons.join('; ') } : {}) };
      },
    } },
  };
}
export const checks = [
  { name: 'game: the lips of someone who speaks move while the sentence sounds, more than before, after and on a silent one beside them, and the answer says for how long', in: ['game'], changes: true, code: `
      // Two of the same person side by side, in the picture (the game leaves a face alone that is out of it and further off): one speaks, one is
      // silent. Read are the bones around the mouth, as distances within the head, so that a head that turns counts for nothing.
      const [x, y, z] = await me.pos(), far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * 1000, mid = l => [0, 1, 2].map(k => l.reduce((a, v) => a + v[k], 0) / l.length), two = [];
      try {
        for (const side of [-0.45, 0.45]) two.push(await spawn.ped("cs_mandy", { hold: true, at: [x + 3, y + side, z], heading: 90 }));
        const eye = (await two[0].bone("skel_head")).pos; await cam.set({ pos: [eye[0] - 1.8, y, eye[2] + 0.05], target: [eye[0], y, eye[2]], fov: 45 }); await sleep(500);
        const calls = [], parts = [];
        for (const p of two) {
          const id = async n => Number(await native.GET_ENTITY_BONE_INDEX_BY_NAME(p, { joaat: n })), head = await id("skel_head"), idx = Array.from({ length: await id("skel_r_clavicle") - head - 1 }, (_, i) => head + 1 + i), jaw = idx.indexOf(await id("FB_Jaw"));
          // The game sets the bones of a face up a moment after somebody comes into the picture: later still in a game that has just started.
          let part; await until(async () => {
          const v = await native.batch(idx.map(i => ["GET_WORLD_POSITION_OF_ENTITY_BONE", p, i])), f = await native.GET_ENTITY_FORWARD_VECTOR(p), [fx, fy] = Array.isArray(f) ? f : [f.x, f.y];
          // From the joint of the jaw, in mm: forward, to the left, up. The lips are the foremost bones below it, the widest step in height between them is the mouth.
          const at = v.map((b, i) => { const [a, c, d] = b.map((q, k) => (q - v[jaw][k]) * 1000); return { i: idx[i], f: a * fx + c * fy, l: c * fx - a * fy, u: d }; }), front = at.filter(b => b.f > 75 && b.f < 100 && b.u > -60 && b.u < 5), m = front.map(b => b.l).sort((a, b) => a - b)[front.length >> 1];
          const lips = front.filter(b => Math.abs(b.l - m) < 9).sort((a, b) => a.u - b.u); let cut = 1; for (let i = 2; i < lips.length; i++) if (lips[i].u - lips[i - 1].u > lips[cut].u - lips[cut - 1].u) cut = i;
          if (front.length < 2) return false;
          part = { lower: lips.slice(0, cut), upper: lips.slice(cut), skull: at.filter(b => b.u > 60 && b.f < 60) };
          return Object.values(part).every(l => l.length); }, { timeout: 15000, every: 300 }).catch(() => {});
          await expect("lips and skull are found", !!part && Object.values(part).every(l => l.length)); parts.push(Object.values(part).map(l => l.length)); for (const l of Object.values(part)) for (const b of l) calls.push(["GET_WORLD_POSITION_OF_ENTITY_BONE", p, b.i]);
        }
        const stretch = async ms => {
          const rows = [], from = Date.now(); while (Date.now() - from < ms) { const v = await native.batch(calls); let k = 0; rows.push(parts.flatMap(n => { const [lower, upper, skull] = n.map(c => mid(v.slice(k, k += c))); return [far(lower, upper), far(lower, skull)]; })); }
          // How far it goes to and fro within 0.6 s, the middle one of all such stretches: speech goes on, a twitch or a swallow is one of them.
          const by = c => { const l = []; for (let i = 0; i + 15 <= rows.length; i += 5) { const w = rows.slice(i, i + 15).map(r => r[c]); l.push(Math.max(...w) - Math.min(...w)); } return +l.sort((a, b) => a - b)[l.length >> 1].toFixed(1); };
          return { speaker: { gap: by(0), lowerLip: by(1) }, silent: { gap: by(2), lowerLip: by(3) }, frames: rows.length, overTime: rows.length < 15 ? [] : Array.from({ length: Math.floor(rows.length / 10) }, (_, i) => { const w = rows.slice(i * 10, i * 10 + 10).map(r => r[0]); return Math.round(Math.max(...w) - Math.min(...w)); }).join(" ") };
        };
        // The game leaves a face still now and then, and then the answer has to say so. Of three sentences one at least is whole.
        for (let turn = 1; turn <= 3; turn++) {
        const before = await stretch(2500), [s, during] = await Promise.all([two[0].say("Behind the old cinema, as always, at a quarter past nine."), sleep(500).then(() => stretch(4600))]); await sleep(1500); const after = await stretch(2500);
        log("moved to and fro by, in mm:", { before, during, after }, { mouth: s.mouth, seconds: s.seconds, state: s.state, reason: s.reason });
        // Its own count beside the answer's: stretches of ten readings in which the gap changes by more than 2 mm, as a share of 5.4 s.
        const share = during.overTime.split(" "), mine = +(share.filter(q => Number(q) > 2).length / share.length * s.seconds).toFixed(1);
        log("the answer:", { mouth: s.mouth, mouthSeconds: s.mouthSeconds, of: s.seconds, state: s.state, reason: s.reason }, "counted here:", mine);
        const still = Math.max(before.speaker.gap, after.speaker.gap, during.silent.gap, during.silent.lowerLip);
        await expect("the seconds in the answer are those counted here, to 1.8 s (pauses between words count as speaking there): " + s.mouthSeconds + " and " + mine, Math.abs(s.mouthSeconds - mine) <= 1.8);
        if (s.state === "partial") { await expect("partial is said because of the lips, and they did move too little: " + mine, /lips moved for/.test(s.reason) && mine < s.seconds * 0.8); continue; }
        await expect("the lips move by " + during.speaker.gap + " mm, the lower one against the skull by " + during.speaker.lowerLip + ", more than twice what is seen before, after and on the silent one: " + still, during.speaker.gap > 2 * still && during.speaker.lowerLip > 2 * Math.max(before.speaker.lowerLip, after.speaker.lowerLip, during.silent.lowerLip));
        return s.mouth === true && s.state === "verified";
        }
        log("in none of three sentences did the lips move all through"); return false;
      } finally { await cam.release().catch(() => {}); for (const p of two) await p.delete().catch(() => {}); }` },
  { name: 'game: without a sound output a recording still holds the game, also after its own output was taken away and given back', in: ['game'], changes: true, code: `
      // Nothing at all is -120 dB: the quietest street is far above that. With an output of the PC the game plays there.
      const db = async () => { const r = await capture.sound({ seconds: 1.5 }); return { from: r.soundFrom, peakDb: r.sound.peakDb }; }, first = await db(), now = await sound.output();
      if (now.from === "windows") { log("this PC has an output", first); return first.from === "game" && first.peakDb > -90; }
      await expect("the recording says that this PC has no output", now.from === "auteur" && now.playing && /without an output/.test(first.from));
      let off; try { await sound.output({ own: false }); await sleep(500); off = await db(); } finally { await sound.output({ own: true }); }
      const again = await db(); log(first, "taken away", off, "given back", again);
      await expect("the game is in it", first.peakDb > -90);
      await expect("not without one", off.from === "windows" && off.peakDb < -85);
      return again.peakDb > -90;` },
  { name: 'game: a sentence of our own is heard at the actor, weaker from a real distance and not at all out of range', in: ['game'], changes: true, code: `
      // What the game's process played is recorded and searched for the generated WAV itself: match says whether those words
      // are in it whatever the loudness, gainDb how loud. The control is the WAV of another sentence.
      const [x, y, z] = await me.pos(), got = {};
      const p = await spawn.ped("cs_mandy", { hold: true, at: [x + 3, y, z] });
      try {
        const other = await p.say("Purple elephants never whisper under water.", { volume: 0, wait: false, face: false }); await sound.stop(other);
        for (const [name, metres] of [["near", 3], ["far", 21], ["outside", 45]]) {
          await p.setPos([x + metres, y, z]); await sleep(700);
          // The sentence takes 4.4 s and begins when the game gets to it, on a busy computer a second later: all of it has to fit.
          const rec = capture.sound({ seconds: 8, soundFrom: "game" }); await sleep(400);
          const s = await p.say("This is Auteur speaking, one two three four five.", { wait: false, range: 30 });
          await sleep(500);
          const now = await sound.set(s, {}), eye = await native.call("GET_GAMEPLAY_CAM_COORD"), at = await p.pos(), r = await rec;
          const e = Array.isArray(eye) ? eye : [eye.x, eye.y, eye.z];
          got[name] = { metres: Math.hypot(e[0] - at[0], e[1] - at[1], e[2] - at[2] - 0.7), volumeHere: now.volumeHere, state: s.state, silent: !!s.silent, words: (await capture.hear(r, { like: s.file, whole: true })).like, control: (await capture.hear(r, { like: other.file, whole: true })).like.match };
        }
        const { near, far, outside } = got, fell = near.words.gainDb - far.words.gainDb, should = 20 * Math.log10(near.volumeHere / far.volumeHere);
        for (const [n, g] of Object.entries(got)) log(n, [g.metres.toFixed(1) + " m", "match " + g.words.match, "control " + g.control, g.words.gainDb + " dB"].join(", "));
        log("fell by", fell.toFixed(1), "dB, by the distances", should.toFixed(1), "dB");
        await expect("the actor really is further away", far.metres > near.metres + 14);
        await expect("the words are in the recording near the actor", near.words.match > 0.4 && near.words.match > 3 * near.control);
        await expect("the words are in the recording from far", far.words.match > 0.15 && far.words.match > 2 * far.control);
        await expect("they are quieter from far, by what the distance asks for", fell > 6 && Math.abs(fell - should) < 3);
        await expect("out of range the answer says silent and the words are not there", outside.silent && outside.state === "partial" && outside.words.match < 0.12);
        return near.state === "verified" && far.state === "verified";
      } finally { await p.delete().catch(() => {}); }` },
  { name: 'game: two actors speak one after the other, each with their own words', in: ['game'], changes: true, code: `
      const [x, y, z] = await me.pos(), made = [];
      try {
        const a = await spawn.ped("cs_mandy", { hold: true, at: [x + 3, y, z] }); made.push(a);
        const b = await spawn.ped("a_f_x_aa_activewear_casual_mixed_mid_00", { hold: true, at: [x + 3, y + 1.5, z] }); made.push(b);
        // Made once before, so that nobody waits for the speech engine during the recording. The third is never said aloud.
        const files = [];
        for (const [who, text] of [[a, "Where did you park the car?"], [b, "Behind the old cinema, as always."], [a, "Purple elephants never whisper under water."]]) { const q = await who.say(text, { volume: 0, wait: false, face: false }); await sound.stop(q); files.push(q.file); }
        const c = await capture.start({ maxSeconds: 15, maxWidth: 640, soundFrom: "game" }); let first, second, take;
        try { await sleep(300); first = await a.say("Where did you park the car?"); second = await b.say("Behind the old cinema, as always."); await sleep(500); }
        finally { take = await capture.stop(c.clip, { sheetFrames: 0 }); }
        const [one, two, never] = await Promise.all([first.file, second.file, files[2]].map(like => capture.hear(take, { like, whole: true }))).then(l => l.map(h => h.like));
        log("first", one, "for", first.seconds, "s, second", two, "never said", never.match, take.path);
        await expect("both lines are in the sound decoded from the clip", one.match > 0.4 && two.match > 0.4);
        await expect("a sentence nobody said is not", never.match < 0.2);
        return two.at >= one.at + first.seconds - 0.1;
      } finally { for (const p of made) await p.delete().catch(() => {}); }` },
  { name: 'game: the radio finds a station by its music', in: ['game'], changes: true, code: tidy('const car = await spawn.vehicle("banshee"); try { await sleep(1500); const got = []; for (const [ask, want] of [["rap", /VCRR/], ["some latin music", /La Ola|Cocoteo/], ["country", /Back Country/]]) { const r = await radio.tune(ask); got.push(r.state === "verified" && want.test(r.name)); log(ask, r); } const all = await radio.stations(); let no = false; try { await radio.tune("polka"); } catch (e) { no = /rap/.test(e.message) && /radio.stations/.test(e.message); } return got.every(Boolean) && all.length > 15 && no; } finally { await me.leave().catch(() => {}); await car.delete(); }') },
  { name: 'game: the radio of a car is read and tuned', in: ['game'], changes: true, code: tidy('const car = await spawn.vehicle("banshee"); try { await sleep(1500); const was = await radio.now(); const all = await facts.query("radio", { limit: 30 }); const rows = Array.isArray(all) ? all : all.rows || all.results; const other = rows.find(r => (r.name || r.label) && (r.name || r.label) !== was.name); const r = await radio.tune(other.name || other.label); log(was, other, r); return r.state === "verified" } finally { await me.leave().catch(() => {}); await car.delete(); }') },
];
