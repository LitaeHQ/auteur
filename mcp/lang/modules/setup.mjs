// How this user starts the game, kept between sessions (mcp/setup.mjs). Nothing here touches the game or a launcher, so
// every call works with the game closed.
import { findNotes, forget, getSetup, saveNote, savePreferences, saveSetup } from '../../setup.mjs';
import { checkInstall } from '../../install_check.mjs';
import { OWN, given } from '../../pipes.mjs';

const KEEPS = 'Kept on this computer only.';
export const api = [
  { name: 'setup.get', sig: 'setup.get(name?)', returns: '{ game: "running"|"closed", whose: "own"|"user", own: { state: "ready"|"none"|"unknown", start, stop, in, beside, set, facts }, saved, name, location, locationFound, start, preferences, prefers, version, versionOutdated, files, crashLog, notes: [{ title, text, date, version, outdated }], otherSetups, next }', tags: ['start', 'launch', 'boot', 'launcher', 'install', 'location', 'closed', 'preferences', 'graphics', 'preset', 'settings', 'whose game', 'own game', 'separate settings'],
    summary: 'How a game is started: Auteur\'s own (own: with its own settings, saves, mods and caches, for films and all other work) and the user\'s (start: only when they mean theirs or want to play), and everything noted about their launcher. whose says which of the two answers now. next says what to do when something is missing. outdated marks a note written before the launcher\'s files changed. Works with the game closed. Auteur never starts a game itself: run the command with your own tools.',
    example: 'return await setup.get()' },
  { name: 'setup.save', sig: 'setup.save({ name: name | null, location: name | null, start: text | null, own: text | false | null, preferences: any, version: name | null, files: name | list | null, crashLog: name | null, default: true })', returns: '{ saved, new, default, stillMissing, warnings }', tags: ['remember', 'start', 'launch', 'launcher', 'install', 'location', 'version', 'preferences'],
    summary: `Remember how the user starts the game, after asking them. Only what you give changes; null clears a field. location is a folder or program; start is a command or the steps in words; own is the command that starts a game of Auteur\'s own beside the user\'s, or false when their launcher cannot start a second set of settings (needed only when setup.get() says that own is unknown); preferences is text, for wishes setup.prefer has no value for; files names up to 12 files that change with an update (a version file is best; without it the programs in location count); crashLog is the launcher's crash log or its folder. Another name makes another setup, default: true makes it the usual one. No passwords. ${KEEPS}`,
    example: 'return await setup.save({ name: "My launcher", location: "D:/Games/Launcher", start: "Open launcher.exe, choose the game, press Play", version: "1.4" })' },
  { name: 'setup.use', sig: 'setup.use("own" | "user")', returns: '{ whose, note }', tags: ['which game', 'switch game', 'two games', 'my game', 'own game', 'second game'],
    summary: 'With two games running: speak to Auteur\'s own or to the user\'s from the next script on. Not needed otherwise: a session finds the game that runs, the user\'s first, and one that began in Auteur\'s own never goes on in the user\'s by itself. Everything else running in this session has to be stopped first. status says which game answers.',
    example: 'return await setup.use("own")' },
  { name: 'setup.prefer', sig: 'setup.prefer({ window: "windowed" | "borderless" | "fullscreen" | null, sound: "on" | "silent" | null, show: "pictures" | "video" | "both" | "nothing" | null, ask: "never" | "when unclear" | "before big changes" | null, overlay: true | null, videoWidth: number | null, videoFps: number | null, stays: "every game" | "this game" | null, folder: name | null })  |  setup.prefer()', returns: '{ saved, preferences, note }  |  { preferences: { name: { value, from: "user" | "default", takes, usedBy } }, asked }', tags: ['preferences', 'remember what i like', 'always', 'never ask again', 'stop asking', 'windowed', 'full screen', 'silent', 'pictures or video', 'default options'],
    summary: `Remember what the user always wants; every later session follows it. window: "windowed" | "borderless" | "fullscreen" and sound: "on" | "silent" are for whoever starts the game. show: "pictures" | "video" | "both" | "nothing" is what capture.show gives. ask: "never" | "when unclear" | "before big changes" is how much you ask them ("never ask again" is ask: "never"). stays: "every game" makes what stays in the game (routines.start) begin again after a restart, and only when the user says yes to that; "this game" turns it off. overlay, videoWidth, videoFps and folder are what shot and capture.* take when the script does not say; their answer then has fromPreferences. Only what you give changes, null clears one. Without anything: every preference with its value and what follows it. Save what the user said, also when they say it in passing; Auteur itself has them asked once at most. ${KEEPS}`,
    example: 'await setup.prefer({ window: "windowed", sound: "silent", show: "video", ask: "never" }); return await setup.prefer()' },
  { name: 'setup.check', sig: 'setup.check()', returns: '{ ok, problems: [{ what, next }], optional: [{ what, next }], fine: [what was looked at and is right] }', tags: ['install', 'broken', 'not working', 'does not work', 'diagnose', 'repair', 'cannot connect', 'missing', 'version', 'vicehook', 'update', 'pipe'],
    summary: 'What is wrong with this install, and the exact next step for each thing: Node, the settings file, the game folder, ViceHook and its version, the addon (missing, another version than this server, set aside after a crash, not loaded, older than its file), a Windows library that is missing, the capture helper, the downloaded data, and the pipe to the game. Changes nothing. Works with the game closed; status shows the same problems. Without an agent: node tools\\check-install.mjs.',
    example: 'return await setup.check()' },
  { name: 'setup.note', sig: 'setup.note({ title, text, setup: name })', returns: '{ saved, setup, replaced, confirmed }', tags: ['remember', 'note', 'launcher', 'graphics', 'preset', 'settings', 'quirk'],
    summary: `Write down one thing learned about the launcher: its graphics presets, which settings it has and where, a quirk. It is kept with the date and the version. The same title replaces the note (the old text is in the answer); the title alone confirms that it still holds. Up to 8000 characters; short ones are shown in full whenever the game is closed. setup names another setup than the default. ${KEEPS}`,
    example: 'return await setup.note({ title: "Graphics presets", text: "Low, Medium and High, under Settings > Graphics" })' },
  { name: 'setup.notes', sig: 'setup.notes(words = "", { setup: name })', returns: '[{ title, text, date, version, outdated, setup }]', tags: ['note', 'search', 'launcher', 'graphics', 'preset', 'settings'],
    summary: 'The notes that hold all of these words, in full, best first; without words all of them. Works with the game closed.',
    example: 'return await setup.notes("graphics presets")' },
  { name: 'setup.forget', sig: 'setup.forget({ note, setup: name })', returns: '{ forgotten, text | was, default }', tags: ['remove', 'delete', 'note', 'launcher'],
    summary: 'Remove one note by its title, or, with only setup, a whole setup and its notes. The answer holds what was removed.',
    example: 'return await setup.forget({ note: "Graphics presets" })' },
];

export function install({ E, s, GtaError }) {
  const said = f => async (...args) => { try { return await f(...args); } catch (e) { throw new GtaError(e.message); } };
  return { globals: { setup: {
    get: said(name => getSetup(name, !s.offline, E.bridge.pipe)),
    use: said(which => {
      if (which !== 'own' && which !== 'user') throw Error(`setup.use takes "own" (Auteur's own game) or "user" (the user's), and it got ${JSON.stringify(which)}.`);
      if (given()) return { whose: null, note: 'Nothing changed: this session was started for one game (AUTEUR_PIPE), and stays with it.' };
      if (E.sessions.size > 1) throw Error('setup.use: other scripts of this session still run in the game it speaks to now. Stop them first: routines shows them.');
      E.bridge.use(which);
      return { whose: which, note: 'From the next script on. Handles and names of the other game mean nothing in this one.' };
    }),
    prefer: said(given => savePreferences(given)),
    check: said(async () => { const { MODULE_PROBLEMS } = await import('../modules.mjs'); return await checkInstall({ hello: s.offline ? null : s.h, reached: s.offline || null, parts: MODULE_PROBLEMS, pipe: E.bridge.pipe, ours: E.bridge.pipe === OWN }); }),
    save: said(given => saveSetup(given)),
    note: said(given => saveNote(given)),
    async notes(words = '', { setup } = {}) { return await said(() => findNotes(words, { setup }))(); },
    forget: said(given => forget(given)),
  } } };
}

export const checks = [
  { name: 'setup.get: a game answers', code: 'const r = await setup.get(); return r.game === "running" && Array.isArray(r.notes ?? [])' },
  { name: 'setup.check: looks at everything and has a next step for each problem', code: 'const r = await setup.check(); return Array.isArray(r.fine) && r.fine.length > 3 && r.problems.every(p => p.what && p.next) && r.ok === !r.problems.length' },
  // Only where the store is the simulator's own (tools/sim/session.mjs): in the game it is the user's.
  { name: 'setup: save, note, find, replace, forget', in: ['sim'], code: `const name = "check " + Date.now(), saved = await setup.save({ name, start: "press Play", version: "1" });
await setup.note({ title: "Presets", text: "Low, High", setup: name });
const again = await setup.note({ title: "presets", text: "Low, Medium, High", setup: name }), found = await setup.notes("medium", { setup: name }), all = await setup.get(name);
const note = await setup.forget({ note: "Presets", setup: name }), gone = await setup.forget({ setup: name });
return saved.new && again.replaced === "Low, High" && found.length === 1 && all.start === "press Play" && all.notes.length === 1 && note.text === "Low, Medium, High" && gone.forgotten === name` },
  { name: 'setup: a preference is followed by a call that has the option, and the script\'s own option goes first', in: ['sim'], code: `await setup.prefer({ overlay: false, show: "pictures" });
const a = await shot(), b = await shot({ overlay: true }), c = await capture.show(); await setup.prefer({ overlay: null, show: null }); const d = await shot();
return a.fromPreferences?.overlay === false && a.overlay.requested === false && !b.fromPreferences && b.overlay.requested && c.as === "pictures" && c.fromPreferences.show === "pictures" && !d.fromPreferences` },
];
