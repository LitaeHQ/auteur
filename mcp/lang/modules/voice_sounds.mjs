// The sound effects of the game itself: found by words and by what was measured of them (knowledge/sounds_index.mjs), and as a file
// for whatever takes one (game-sound.mjs). sound.play and the sounds of a film take the same words.
// Named to be loaded after voice.mjs, which makes the namespace "sound".
import { onlyNumbers } from '../onoff.mjs';
import { gameSound, pick } from '../game-sound.mjs';
import { fileNamed, searchSounds, soundsLike } from '../../knowledge/sounds_index.mjs';

export const api = [
  { name: 'sound.find', sig: 'sound.find(words, { limit = 6, perFile = 4, like = false } = {})', returns: '{ available, found, files: [{ file, of, fits, sounds: [{ sound, seconds, db, hz?, every?, steady? }], missing? }], reason? }', tags: ['search sounds', 'which sounds are there', 'sound effects', 'game sounds', 'sound library', 'find a sound', 'similar sound'],
    summary: 'Offline. The sound effects in the game\'s own files (no speech, radio or score), by what makes them: one or two plain words ("gas pump", "crowd", "rooster"), best first; words like beep, steady, short, low choose within a file. The files have names, most sounds in them only a number, so each is described by measurement: seconds, db (loudness, 0 the most), hz (a clear pitch), every (seconds from one beat to the next), steady (goes on evenly: good with loop: true). of: how many the file holds; the name of a file ("doors/doors.hangar") lists them all. missing: what was asked and is not in the name. like: true with the name of a sound: others that measure alike, whatever makes them, one per row with apart (0 is the same). sound is what sound.play, the sound of film.take and film.cut take.',
    example: 'const r = await sound.find("gas pump", { limit: 2 }); return r.files[0].sounds[0]' },
  { name: 'sound.file', sig: 'sound.file(sound)', returns: '{ file, sound, seconds, db, hz?, every?, steady?, without?, others? }', tags: ['sound as a file', 'decode a sound', 'wav of a game sound'], summary: 'Offline. A sound of the game (a name from sound.find, or words) as a WAV on this computer, for whatever wants a file: capture.hear(clip, { like: file }) proves that it was heard. It is decoded from the game\'s own files once and kept in the temp folder.', example: 'return await sound.file("rooster")' },
];

export function install({ GtaError }) {
  const no = who => why => { throw new GtaError(`${who}: ${why}`); };
  const nameOf = v => (typeof v === 'string' ? v : v?.game?.sound ?? v?.sound);
  return { into: { sound: {
    async find(words, opts = {}) {
      const { like = false, limit = 6, perFile = 4 } = opts;
      onlyNumbers({ limit, perFile }, ['limit', 'perFile'], 'sound.find', GtaError);
      words = nameOf(words);
      if (typeof words !== 'string' || !words.trim()) no('sound.find')('say what makes the sound, in one or two words ("gas pump")');
      if (like) { const l = soundsLike(pick(words, no('sound.find')).facts.sound, { limit }); return { available: true, found: l.length, files: l.map(({ apart, ...s }) => ({ file: s.sound.split('/').slice(0, 2).join('/'), apart, sounds: [s] })) }; }
      const one = fileNamed(words);
      return one ? { available: true, found: 1, files: [{ ...one, fits: 1 }] } : searchSounds(words, { limit, perFile });
    },
    async file(sound) {
      if (typeof nameOf(sound) !== 'string') no('sound.file')('give the name of a sound from sound.find, or words');
      return await gameSound(nameOf(sound), no('sound.file'));
    },
  } } };
}

export const checks = [
  { name: 'sound.find: found by words, and only what is there; the truck in reverse is a tone that beeps about once a second', code: `
      const r = await sound.find("the beep of a truck in reverse"); if (!r.available) { log("not on this machine: " + r.reason); return true; }
      const s = r.files[0].sounds[0], none = await sound.play("a lion roaring").then(() => "", e => e.message);
      const f = await sound.file(s.sound), like = await sound.find(s.sound, { like: true, limit: 3 });
      log(r.files[0].file, s, none, like.files.map(x => x.file));
      return /reverse_beeps/.test(r.files[0].file) && s.hz > 900 && s.hz < 2000 && s.every > 0.4 && s.every < 1.5 && /no sound called/.test(none) && f.seconds === s.seconds && like.files.length === 3;` },
  { name: 'sound.play: a sound of the game on a parked truck is in the recording, one that was not played is not', in: ['game'], changes: true, code: `
      const truck = await spawn.vehicle("benson", { inside: false });
      try {
        await cam.lookAt(truck, { distance: 8 });
        const made = await sound.play("the beep of a truck in reverse", { on: truck, range: 60 }), rec = await capture.sound({ seconds: 6 });
        const heard = (await capture.hear(rec, { like: made.game.file })).like, other = (await capture.hear(rec, { like: (await sound.file("rooster")).file })).like;
        await sound.stop(made); log(made, heard, other);
        return heard.match > 0.4 && other.match < 0.25;
      } finally { await cam.release(); await truck.delete(); }` },
  { name: 'sound.play: a sound at a place is as loud as the camera on the screen is near, also with a camera of a script', changes: true, code: `
      const [x, y, z] = await me.pos(), place = [x + 60, y, z + 20], got = [];
      const r = await sound.find("the beep of a truck in reverse"); if (!r.available) { log("not on this machine: " + r.reason); return true; }
      const made = await sound.play("the beep of a truck in reverse", { at: place, range: 30, loop: true });
      try {
        for (const m of [3, 15, 40]) { await cam.set({ pos: [place[0], place[1] - m, place[2]], target: place }); await sleep(500); got.push((await sound.set(made, {})).volumeHere); }
        log(got); return Math.abs(got[0] - 0.9) < 0.03 && Math.abs(got[1] - 0.5) < 0.03 && got[2] === 0;
      } finally { await sound.stop(made); await cam.release(); }` },
];
