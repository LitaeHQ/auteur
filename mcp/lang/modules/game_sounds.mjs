// The sound effects of the game itself: found by words and by what was measured of them (knowledge/sounds_index.mjs), and as a file
// for whatever takes one (game-sound.mjs). sound.play and the sounds of a film take the same words.
import { onlyNumbers } from '../onoff.mjs';
import { gameSound, pick } from '../game-sound.mjs';
import { fileNamed, searchSounds, soundsLike } from '../../knowledge/sounds_index.mjs';

export const api = [
  { name: 'sound.find', sig: 'sound.find(words, { limit = 6, perFile = 4, like } = {})  |  sound.find({ like, limit = 6 })  |  sound.file(sound)', returns: '{ available, found, files: [{ file, of, fits, sounds: [{ sound, seconds, db, hz?, every?, steady? }], missing? }], reason? }  |  [{ sound, ..., apart }]  |  { file, sound, seconds, ... }', tags: ['search sounds', 'which sounds are there', 'sound effects', 'game sounds', 'sound library', 'find a sound', 'similar sound'],
    summary: 'Offline. The sound effects in the game\'s own files (no speech, radio or score), by what makes them: one or two plain words ("gas pump", "crowd", "rooster"), best first; words like beep, steady, short, low choose within a file. The files have names, most sounds in them only a number, so each is described by measurement: seconds, db (loudness, 0 the most), hz (a clear pitch), every (seconds from one beat to the next), steady (goes on evenly: good with loop: true). of: how many the file holds; the name of a file ("doors/doors.hangar") lists them all. missing: what was asked and is not in the name. like: sounds that measure alike, whatever makes them. sound is what sound.play and the sound of film.take take; sound.file decodes one to a WAV for anything else that wants a file (capture.hear(clip, { like })).',
    example: 'const r = await sound.find("gas pump", { limit: 2 }); return r.files[0].sounds[0]' },
];

export function install({ GtaError }) {
  const no = who => why => { throw new GtaError(`${who}: ${why}`); };
  const nameOf = v => (typeof v === 'string' ? v : v?.game?.sound ?? v?.sound);
  return { into: { sound: {
    async find(words, opts = {}) {
      const { like, limit = 6, perFile = 4 } = typeof words === 'object' && words ? words : opts;
      onlyNumbers({ limit, perFile }, ['limit', 'perFile'], 'sound.find', GtaError);
      if (like !== undefined) return soundsLike(pick(String(nameOf(like)), no('sound.find')).facts.sound, { limit });
      if (typeof words !== 'string' || !words.trim()) no('sound.find')('say what makes the sound, in one or two words ("gas pump"), or { like: sound }');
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
  { name: 'game sounds: found by words, and only what is there; the truck in reverse is a tone that beeps about once a second', code: `
      const r = await sound.find("the beep of a truck in reverse"); if (!r.available) return "skip: " + r.reason;
      check("found", () => /reverse_beeps/.test(r.files[0].file)); const s = r.files[0].sounds[0];
      check("a tone with a beat", () => s.hz > 900 && s.hz < 2000 && s.every > 0.4 && s.every < 1.5);
      const none = await sound.play("a lion roaring").then(() => null, e => e.message); check("no lion, and said so", () => /no sound called/.test(none));
      return s;` },
  { name: 'game: a sound of the game on a parked truck is in the recording, by its pitch and beat', in: ['game'], changes: true, code: `
      const [x, y, z] = await me.pos(), truck = await spawn.vehicle("benson", { at: [x + 6, y + 6, z] });
      try {
        const made = await sound.play("the beep of a truck in reverse", { on: truck, range: 60 }); await sleep(800);
        const clip = await capture.sound({ seconds: 6 }), heard = await capture.hear(clip, { like: made.game.file });
        log(made, heard); check("heard", () => heard.like?.found ?? heard.found ?? heard.like);
        await sound.stop(made); return heard;
      } finally { await truck.delete(); }` },
];
