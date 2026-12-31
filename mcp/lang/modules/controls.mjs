// The player's own controls: press them as a hand on the pad would, and react to a key or a button the player presses.
import { tidy } from '../check_tidy.mjs';
import { CONTROLS, CONTROL_WORDS, KEY_NAMES, controlInstead, controlsNamed, keyNamed } from '../../knowledge/controls.mjs';
import { joaatExact } from '../method_names.mjs';
import { onlyNumbers } from '../onoff.mjs';

export const api = [
  { name: 'me.press', sig: 'me.press(control, { seconds = 0.2, amount = 1 } = {})  |  me.press([control, control], …)  |  me.press({ control: amount, control: amount }, …)', returns: '{ pressed: [names], seconds, heard, moved?, phone?: "out" | "away", unlocked?, state }', changes: 'player', subject: ['player'],
    tags: ['control', 'button', 'press', 'input', 'pad', 'controller', 'walk', 'run', 'sprint', 'jump', 'crouch', 'cover', 'aim', 'reload', 'punch', 'accelerate', 'brake', 'steer', 'horn', 'play the game'], required: ['pressed', 'state'],
    summary: 'Press the player\'s controls the way a hand on the pad does, for a time: the game walks, jumps, reloads, drives or honks by its own rules and animations. Words: ' + CONTROL_WORDS.join(', ') + '; or any name of controls.find(). Several together: ["forward", "sprint"], { gas: 0.6, left: 0.5 } (sticks and pedals take an amount, 0 to 1). "verified": the game read the control as pressed; what came of it depends on where the player is, so look at that too (moved: metres the player went). Seen to work: walking, sprint, jump, crouch, get in (standing at the door) and out, aim, reload, holster, weapon wheel, special ability, driving and steering, horn, looking round, and the phone: "phone" opens it, "menu down", "menu select" and the like work it, "menu back" closes it (half a second after it is up, one page with each press). phone says whether it is "out" or "away" after the press: put it away again, its menu is in every picture. When the player was moved before the game had finished loading them in, the game keeps the phone locked; the press then ends that loading scene (never while the player is still in it), says so in unlocked, and presses again. On foot a gun does not fire on "attack": me.shoot(at) does that.',
    example: 'await me.press(["forward", "sprint"], { seconds: 2 }); return await me.press("jump")' },
  { name: 'controls.find', sig: 'controls.find(words = "")  |  controls.tryKey(key)', returns: '[{ name, where }]', tags: ['control', 'button', 'input', 'key', 'binding', 'hotkey', 'which button'],
    summary: `The ${CONTROLS.length} controls the game knows by name, by the words in it or where it counts ("boat", "radio", "melee"), for me.press and cond.control. controls.tryKey("K") sets off what waits for that key (cond.key) without the keyboard, to try a hotkey out; the game does not see it.`,
    example: 'return controls.find("radio")' },
  { name: 'game.paused', sig: 'game.paused()', returns: '{ paused, why?, forS?, dialogs: [{ heading, text, buttons, safe }], answered: [{ heading, text, chose, by, upForMs }], policy, saving, serving, state }', tags: ['game', 'pause', 'pause menu', 'paused', 'dialog', 'modal', 'message box', 'not answering', 'frozen'], required: ['paused', 'state'],
    summary: 'Whether the game is paused right now and by what (the pause menu, a dialog of the game, game.pause), the dialogs on the screen with their text and buttons, and the ones answered lately. It answers during the pause, and so does everything that only reads; a picture too (shot). What waits for the world (someone driving, a job, a timeline, until.*, sleep) stands still and goes on from the same place afterwards, and its time limits stand still with it. "safe" is the button that changes nothing, null when a person has to choose. saving: the game\'s own save writer: { writing, written, failed, savedByWaiting, last }.',
    example: 'const p = await game.paused(); return p.paused ? p.why : "running"' },
  { name: 'game.resume', sig: 'game.resume({ choose: name, seconds = 8 } = {})', returns: '{ was, paused, tookMs, answered, state, reason? }', changes: 'game', tags: ['game', 'resume', 'unpause', 'close menu', 'dismiss', 'dialog', 'continue'], required: ['state'],
    summary: 'End the pause: the pause menu is backed out of, and a dialog is answered with its safe button (Got It, OK, Back, Cancel, No, Not Now...; never by itself one that retries, quits, loads, deletes or buys, nor one it does not know). It goes by what the game calls the button, in any language; the answer says what it said and what was chosen. A dialog without a clearly safe button is refused: { choose: "text of the button" } names it. seconds is how long it keeps trying (1 to 60); when the pause still stands then, the answer is "failed" with the reason.',
    example: 'const r = await game.resume(); return [r.was, r.answered?.at(-1)]' },
  { name: 'game.dialogs', sig: 'game.dialogs({ auto: "dismiss" | "off", afterMs = 800, closeMenuAfter = 0, saveWait = 60 } = {})  |  game.dialogs({ show: { heading, text, buttons = ["Back"], seconds = 10 } })', returns: '{ policy, dialogs, answered, state }', changes: 'game', tags: ['game', 'dialog', 'modal', 'policy', 'autosave', 'dismiss', 'automatic'], required: ['policy', 'state'],
    summary: 'What happens to a dialog of the game (such as "Couldn\'t autosave") while an agent is connected. "dismiss", as it starts: it is answered with its safe button after afterMs, and one without a safe button is left for a person. "off": every dialog is left. closeMenuAfter: seconds after which a pause menu is closed too; 0, as it starts, leaves it to whoever opened it. saveWait: how many seconds a save of the game may wait for memory while the world loads; the game itself gives up after 100 frames and then shows "Couldn\'t Autosave" (0: as the game does it). Each setting holds until it is changed or the agent that said it disconnects; when two agents disagree the last word wins, for each setting by itself. show puts a page of your own up in the game\'s dialog style, to try this out; it goes by itself after `seconds`.',
    example: 'return await game.dialogs({ auto: "off" })' },
  { name: 'game.pause', sig: 'game.pause({ seconds = 10, freeze = false } = {})', returns: '{ paused, why, closesInS, state, reason? }', changes: 'game', tags: ['game', 'pause', 'pause menu', 'freeze', 'stop time', 'still'], required: ['state'],
    summary: 'Pause the game for at most `seconds` (1 to 120): with its pause menu, or with freeze: true without anything on the screen, the world standing still for a picture. The addon ends it by itself when the time is over, whatever became of the script; game.resume() ends it sooner. sleep and until count on in a pause this script made.',
    example: 'await game.pause({ seconds: 20, freeze: true }); try { await shot() } finally { await game.resume() }' },
];

export function install({ also = () => {}, E, req, op, s, me, sleep, GtaError, cond, globals, round }) {
  const hash = name => joaatExact(name.toLowerCase()) >>> 0;
  const resolve = (what, amount) => {
    const list = Array.isArray(what) ? what.map(w => [w, amount]) : what && typeof what === 'object' ? Object.entries(what) : [[what, amount]];
    if (!list.length) throw new GtaError('me.press(control): a word such as "jump", or a name from controls.find().');
    const out = {};
    for (const [w, a] of list) {
      const instead = controlInstead(w);
      if (instead) throw new GtaError(`me.press("${w}"): ${instead.startsWith('opens') ? 'it ' : 'pressing it does nothing here; '}${instead}`);
      const found = controlsNamed(w);
      if (!found) throw new GtaError(`No control is called ${JSON.stringify(w)}. Words: ${CONTROL_WORDS.join(', ')}. controls.find("${String(w).split(/[\s_]/)[0]}") searches the game's own names.`);
      if (!Number.isFinite(Number(a)) || Math.abs(a) > 1) throw new GtaError(`me.press: the amount for "${w}" is a number from 0 to 1 (an axis also takes -1).`);
      for (const [n, v] of Object.entries(found)) out[n] = v * Number(a);
    }
    return out;
  };
  // ---- the phone ----
  // -1 is away. It counts as out until then: _IS_PED_MOBILE_PHONE_ACTIVE already says no while the phone is still in the hand.
  const phoneState = async () => Number((await globals.native.batch([['_GET_MOBILE_PHONE_STATE_FOR_PED', me]]))[0]);
  const phoneIs = async (out, ms) => { const t0 = Date.now(); while (((await phoneState()) !== -1) !== out) { if (Date.now() - t0 > ms) return false; await sleep(100); } return true; };
  // The game loads the player in with a short scene and keeps the phone locked until that scene is over. Its script ends the
  // scene only while the player is within 3 m of where they came in: moved away before that (a teleport is enough), nobody
  // ends it, and the phone stays locked for as long as the game runs. The scene is known by its cast and by what its script
  // told it: the player in the role "ped", and still in the section "sec_main" (0xE90FDBB8 is set by that script alone).
  const STORY = 'story000', SECTION = 0xE90FDBB8, MAIN = joaatExact('sec_main') >>> 0;
  const isLoadingScene = async address => {
    const at = { address }, section = await globals.scripts.call(at, 'GetHashString', SECTION);
    if (Number(section.result) >>> 0 !== MAIN) return false;
    const [ped, mine] = [await globals.scripts.call(at, 'GetPed', 'ped', 0), (await globals.native.batch([['PLAYER_PED_ID']]))[0]], name = x => String(x?.entity ?? x?.handle ?? x).toLowerCase();
    return !!ped.result && name(ped.result) === name(mine);
  };
  // Whether the player is still being loaded in. The scene itself does not say where it stands (its origin is never set), so the
  // game is asked what its own scripts ask: is the player in a scene or a scenario, or the picture still dark. Nearby, the game
  // ends its scene half a second after the player is out of it: one that runs on for 2 s after that was left behind.
  const stillLoadedIn = async scene => {
    for (const t0 = Date.now(); ; await sleep(200)) {
      const [playing, using, lit] = await globals.native.batch([['IS_ENTITY_PLAYING_ANIM_SCENE', me, 31, '0x0:0x0'], ['IS_PED_USING_ANY_SCENARIO', me, 0], ['IS_SCREEN_FADED_IN']]);
      if (playing !== false || using !== false || lit !== true) return 'the game is still loading the player in, or the player is in a scene or a scenario of another kind: the loading scene was left alone, try again when the player stands free';
      if ((await scene.state()).IsRunning !== true) return 'the game has just ended its loading scene by itself: press again';
      if (Date.now() - t0 >= 2000) return null;
    }
  };
  const endLoadingScene = async () => {
    if (!globals.hooks?.methods) return { ended: false, why: 'this addon cannot watch the script' };
    const seen = await globals.hooks.methods(undefined, { ms: 400, script: STORY, method: 'IsRunning', limit: 200 }), at = (seen.methods || []).filter(m => m.method === 'IsRunning').map(m => m.sample?.[0]).filter(Boolean);
    for (const address of new Set(at)) {
      const scene = globals.anim.scene.of(String(address));
      if (!(await isLoadingScene(String(address)).catch(() => false)) || (await scene.state()).IsRunning !== true) continue;
      const why = await stillLoadedIn(scene);
      if (why) return { ended: false, why };
      let running = (await scene.stop()).running;
      // It ends at its next turn, and while the game still loads that turn can be seconds away.
      for (const end = Date.now() + 6000; running !== false && Date.now() < end; await sleep(200)) running = (await scene.state()).IsRunning === true;
      return { ended: running === false, ...(running !== false && { why: 'the scene did not stop' }) };
    }
    return { ended: false, why: 'the scene of the start is not running' };
  };
  const press = async (control, options = {}) => {
    const names = Object.keys(resolve(control, options.amount ?? 1)), wants = names.includes('INPUT_PHONE'), was = await phoneState().catch(() => -1) !== -1;
    let r = await pressed(control, options);
    if (r.state !== 'verified' || !(was || wants)) return r;
    if (!was && !(await phoneIs(true, 2000))) {
      // Asked for and not given: the one thing known to lock it is looked for, and the button is pressed once more.
      const lock = await endLoadingScene().catch(e => ({ ended: false, why: String(e.message || e).slice(0, 160) }));
      // The game's script takes the lock off at a moment of its own, and a press before that is lost: pressed again until the phone comes.
      if (lock.ended) for (let i = 0; i < 3; i++) { await sleep(1000); r = { ...(await pressed(control, options)), unlocked: 'the scene with which the game had loaded the player in was still running and kept the phone locked: it was ended' }; if (await phoneIs(true, 4000)) break; }
      if (r.unlocked) also('me.press', r.unlocked);
      // Just unlocked, the phone can take more than 3 s to come (seen on 2026-12-24, on a busy computer).
      if (!lock.ended || !(await phoneIs(true, 8000))) return { ...r, phone: 'away', state: 'dispatched', reason: `the game read the button, but the phone did not come out${lock.ended ? '' : ` (${lock.why})`}` };
    } else if (was) await phoneIs(false, 1500);
    return { ...r, phone: await phoneState() !== -1 ? 'out' : 'away', ...(await phoneState() !== -1 && { note: 'the phone is still out and its menu is on the screen, in pictures too: me.press("menu back") puts it away (each press goes one page back)' }) };
  };
  const pressed = async (control, { seconds = 0.2, amount = 1 } = {}) => {
    if (!(seconds > 0 && seconds <= 60)) throw new GtaError('me.press(control, { seconds }): more than 0, at most 60.');
    const controls = resolve(control, amount), names = Object.keys(controls), ms = Math.max(50, Math.round(seconds * 1000));
    const name = 'press-' + names[0].slice(6).toLowerCase();
    // Every frame, as the game asks for it: what is set counts for the next frame only.
    const [at] = await Promise.all([me.pos(), globals.game.every(0, [...names.map(n => ['SET_CONTROL_VALUE_NEXT_FRAME', 0, hash(n), controls[n]]), ...names.map(n => ['GET_CONTROL_NORMAL', 0, hash(n)])], { for: ms, name })]);
    await sleep(ms);
    const [job, to] = await Promise.all([globals.game.job(name), me.pos()]), read = (job.last || []).slice(names.length), heard = names.filter((_, i) => Math.abs(read[i]) > 0.05);
    const moved = round(Math.hypot(...to.map((v, i) => v - at[i])), 1);
    return { pressed: names, seconds: ms / 1000, heard, ...(moved >= 0.3 ? { moved } : {}), state: heard.length ? 'verified' : job.error ? 'failed' : 'dispatched', ...(job.error ? { reason: job.error } : {}) };
  };
  const key = (k, { held = false, block = false } = {}) => {
    const vk = keyNamed(k);
    if (!vk) throw new GtaError(`No key is called ${JSON.stringify(k)}. Keys: ${KEY_NAMES.join(', ')}.`);
    if (vk === 45) throw new GtaError('Insert belongs to ViceHook (it reloads the plugins) and never reaches Auteur: take another key.');
    return { key: vk, ...(held ? { held: true } : {}), ...(block ? { block: true } : {}) };
  };
  const control = (name, { held = false } = {}) => {
    const found = controlsNamed(name);
    if (!found) throw new GtaError(`No control is called ${JSON.stringify(name)}. Words: ${CONTROL_WORDS.join(', ')}; controls.find("words") searches the game's own names.`);
    const n = Object.keys(found)[0];
    return cond.native([held ? 'IS_CONTROL_PRESSED' : 'IS_CONTROL_JUST_PRESSED', 0, hash(n)], '==', true);
  };
  // ---- the game's own pauses (addon/src/engine/pause.cpp) ----
  const told = r => {
    const { forMs, clock, ...v } = r;
    return { ...v, ...(forMs !== undefined ? { forS: round(forMs / 1000, 1) } : {}) };
  };
  const paused = async () => told(await op('pause.status', {}));
  const resume = async ({ choose, seconds = 8 } = {}) => {
    if (!(seconds >= 1 && seconds <= 60)) throw new GtaError('game.resume({ seconds }): how long to try, 1 to 60.');
    return told(await op('pause.end', { ms: seconds * 1000, ...(choose !== undefined ? { choose: String(choose) } : {}) }));
  };
  const dialogs = async ({ auto, afterMs, closeMenuAfter, saveWait, show } = {}) => {
    if (auto !== undefined && auto !== 'dismiss' && auto !== 'off') throw new GtaError('game.dialogs({ auto }): "dismiss" or "off".');
    onlyNumbers({ afterMs, closeMenuAfter, saveWait }, ['afterMs', 'closeMenuAfter', 'saveWait'], 'game.dialogs', GtaError);
    const set = told(await op('pause.policy', { ...(auto ? { dialogs: auto === 'off' ? 'leave' : auto } : {}), ...(afterMs !== undefined ? { afterMs } : {}), ...(closeMenuAfter !== undefined ? { menuAfterS: closeMenuAfter } : {}), ...(saveWait !== undefined ? { savePatienceS: saveWait } : {}) }));
    if (!show) return set;
    if (!show.heading || !show.text) throw new GtaError('game.dialogs({ show }): { heading, text, buttons, seconds }.');
    return told(await op('pause.dialog', { buttons: ['Back'], ...show }));
  };
  const pause = async ({ seconds = 10, freeze = false } = {}) => {
    if (!(seconds >= 1 && seconds <= 120)) throw new GtaError('game.pause({ seconds }): 1 to 120.');
    const r = told(await op('pause.open', { how: freeze ? 'freeze' : 'menu', seconds }));
    s.ownPause = E.bridge.paused;  // sleep and until count on in this one
    return r;
  };
  return {
    globals: { controls: {
      find(words = '') { const w = String(words).toUpperCase().split(/[\s_]+/).filter(Boolean); return CONTROLS.filter(c => w.every(x => (c.name + ' ' + c.where.toUpperCase()).includes(x.replace(/S$/, '')))); },
      async tryKey(k) { return { ...(await req('key', { key: key(k).key })), state: 'verified' }; },
    } },
    into: { Player: { press }, cond: { key, control }, game: { paused, resume, dialogs, pause } },
  };
}

export const checks = [
  { name: 'game: work under way stands still in a pause and goes on afterwards, as it does without one', changes: true, in: ['game'], code: `
      const timer = async () => (await native.batch([["GET_GAME_TIMER"]]))[0], stood = async () => (await game.paused()).stoodStillMs ?? 0;
      const run = async (seconds, freeze) => {
        const name = "verify-pause", w0 = await timer(), s0 = await stood(); let show;
        try {
          await game.every(100, [["GET_GAME_TIMER"]], { for: 4000, keep: 64, name });
          show = await timeline.start({ duration: 3.5, tracks: [{ name: "wave", kind: "value", value: "sin(t)" }], cues: [{ at: 0.5, calls: [["GET_GAME_TIMER"]] }, { at: 3, calls: [["GET_GAME_TIMER"]] }] });
          const late = until.any({ never: cond.dead(me) }, { timeout: 3000, soft: true }).then(async r => ({ timedOut: r.timedOut, worldMs: await timer() - w0 })); late.catch(() => {});
          await sleep(1000); const during = {};
          if (seconds) {
            const p = await game.pause({ seconds, freeze }); Object.assign(during, { state: p.state, why: p.why });
            const a = [await timer(), (await game.job(name)).ticks]; await sleep(1200); const b = [await timer(), (await game.job(name)).ticks];
            during.still = a[0] === b[0] && a[1] === b[1]; during.ticks = b[1];
            await until(async () => !(await game.paused()).paused, { timeout: (seconds + 10) * 1000, every: 150 });
          }
          const l = await late; await until(async () => await timer() - w0 > 4400, { timeout: 12000 });
          const job = await game.job(name), end = await show.status();
          return { ...during, late: l, stoodMs: await stood() - s0, job: [job.state, job.ticks], cues: end.cues.map(c => c.count) };
        } finally { if ((await game.paused()).paused) await game.resume(); await show?.stop().catch(() => {}); await game.stopJob(name).catch(() => {}); }
      };
      const control = await run(0), menu = await run(5, false), freeze = await run(3, true);
      log(control, menu, freeze);
      await expect("without a pause nothing stood still", control.stoodMs < 400);
      for (const [n, r, ms] of [["the menu", menu, 5000], ["the freeze", freeze, 3000]]) {
        await expect(n + " paused the game and the world stood still in it", r.state === "verified" && r.still && r.stoodMs > ms - 1500 && r.stoodMs < ms + 3500);
        await expect(n + ": the wait ran out in the world's time", r.late.timedOut === true && Math.abs(r.late.worldMs - control.late.worldMs) < 700);
        // A job that had run on in the pause would have been over right after it. How many turns fit into its time is up to how fast the computer draws.
        await expect(n + ": the job went on after it, for more than half of what was left, and ended as the control did", r.job[0] === control.job[0] && r.job[1] > r.ticks + (control.job[1] - r.ticks) / 2 && r.job[1] <= control.job[1] + 6);
        await expect(n + ": each cue of the timeline fired once", r.cues.every(c => c === 1) && control.cues.every(c => c === 1));
      }
      return true` },
  { name: 'game: a dialog is read, answered with its safe button, and left alone when that is switched off', changes: true, in: ['game'], code: `
      const up = async () => (await game.paused()).dialogs.length, was = (await game.paused()).policy;
      try {
        const left = await game.dialogs({ auto: "off", show: { heading: "Auteur check", text: "Left alone.", buttons: ["Back"], seconds: 15 } }); await sleep(2500);
        const p = await game.paused(), alone = p.dialogs.length; const r = await game.resume(), a = r.answered.at(-1); await until(async () => !(await up()), { timeout: 5000 });
        await game.dialogs({ auto: "dismiss", show: { heading: "Auteur check 2", text: "Delete everything?", buttons: ["Yes", "No"], seconds: 15 } });
        await until(async () => !(await up()), { timeout: 8000 }); const b = (await game.paused()).answered.at(-1);
        log(left.state, p.dialogs, r.state, a, b);
        // The same while the world stands still, as behind the game's own dialogs: read there, and both ended by one call.
        await game.dialogs({ auto: "off" }); await game.pause({ seconds: 12, freeze: true });
        await game.dialogs({ show: { heading: "Auteur check 3", text: "In a pause.", buttons: ["Yes", "Cancel"], seconds: 12 } }); await sleep(1500);
        const q = await game.paused(), e = await game.resume(), c = e.answered.at(-1), after = await game.paused();
        log(q.paused, q.why, q.dialogs, e.state, e.was, c, after.paused);
        await expect("in a pause the dialog was read and named as the reason", q.paused && /Auteur check 3/.test(q.why) && q.dialogs.length === 1);
        await expect("one call answered it and ended the pause", e.state === "verified" && c.heading === "Auteur check 3" && c.chose === "Cancel" && !after.paused && !after.dialogs.length);
        await expect("the dialog was read", p.dialogs[0]?.heading === "Auteur check" && /Left alone/.test(p.dialogs[0].text));
        await expect("with the policy off it stayed for 2.5 s", alone === 1);
        await expect("a call answered it", r.state === "verified" && a.chose === "Back" && a.by === "call");
        await expect("the policy answered the next one with No", b.heading === "Auteur check 2" && b.chose === "No" && b.by === "policy" && b.upForMs < 5000);
        return true;
      } finally { await game.dialogs({ auto: was.dialogs === "leave" ? "off" : "dismiss", afterMs: was.afterMs }); const p = await game.paused(); if (p.paused || p.dialogs.length) await game.resume(); }` },
  { name: 'game: a dialog that offers to retry is answered with Got It, and one that only quits is left alone', changes: true, in: ['game'], code: `
      const was = (await game.paused()).policy, up = async () => (await game.paused()).dialogs;
      try {
        await game.dialogs({ auto: "dismiss", afterMs: 500, show: { heading: "Auteur check 4", text: "It did not work.", buttons: ["Retry", "Got It"], seconds: 12 } });
        await until(async () => !(await up()).length, { timeout: 6000, soft: true }); const a = (await game.paused()).answered.at(-1);
        await game.dialogs({ show: { heading: "Auteur check 5", text: "Leave the game?", buttons: ["Quit"], seconds: 6 } }); await sleep(3000);
        const b = await up(), last = (await game.paused()).answered.at(-1); await until(async () => !(await up()).length, { timeout: 8000, soft: true });
        log(a, b, last);
        await expect("Retry and Got It: Got It, by itself", a?.heading === "Auteur check 4" && a.chose === "Got It" && a.by === "policy" && a.upForMs < 3000);
        await expect("Quit alone has no safe button and was not pressed", b.length === 1 && b[0].heading === "Auteur check 5" && b[0].safe === null && last.heading === "Auteur check 4");
        return true;
      } finally { await game.dialogs({ auto: was.dialogs === "leave" ? "off" : "dismiss", afterMs: was.afterMs }); }` },
  { name: 'words name the game\'s controls, and a wrong one is refused with the words there are', code: `
      const r = controls.find("radio"), all = controls.find(); let bad = "", amount = "", k = "";
      try { await me.press("levitate") } catch (e) { bad = e.message }
      try { await me.press({ gas: 5 }) } catch (e) { amount = e.message }
      try { cond.key("Insert") } catch (e) { k = e.message }
      let map = "", lamp = ""; try { await me.press("map") } catch (e) { map = e.message } try { await me.press("headlights") } catch (e) { lamp = e.message }
      log(all.length, r.map(x => x.name), bad, amount, k, map, lamp);
      return map.includes("game.pause({ seconds })") && /car.lights/.test(lamp) && all.length > 300 && r.some(x => x.name === "INPUT_VEH_NEXT_RADIO") && /No control is called "levitate"/.test(bad) && /0 to 1/.test(amount) && /belongs to ViceHook/.test(k)` },
  { name: 'game: the player walks, and takes the phone out and puts it away, by the buttons', changes: true, in: ['game'], code: tidy(`
      const fov = async () => (await native.batch([["GET_FINAL_RENDERED_CAM_FOV"]]))[0], back = async () => { let r; for (let i = 0; i < 5; i++) { r = await me.press("menu back"); if (r.phone !== "out") break; await sleep(500); } return r; };
      const before = await fov(), walk = await me.press(["forward", "sprint"], { seconds: 1.2 });
      let open, phone = null, closed;
      try { open = await me.press("phone"); await until(async () => (await fov()) < 30, { timeout: 4000, every: 150, soft: true }); phone = await fov(); await sleep(500); }
      finally { closed = await back(); }
      await until(async () => (await fov()) > 40, { timeout: 2000, every: 150, soft: true }); const after = await fov();
      log(walk, before, open, phone, closed, after);
      return walk.state === "verified" && walk.moved > 1.5 && walk.phone === undefined && open.phone === "out" && phone < 30 && closed.phone === "away" && after > 40`) },
  { name: 'a rule on a key fires for each press, and one on two things that move sees them come together', changes: true, in: ['sim'], code: `
      await game.when(cond.key("K"), { then: [["GET_CLOCK_MINUTES"]], once: false, for: 8000, name: "verify-hotkey" });
      await sleep(150); const before = (await game.job("verify-hotkey")).fires;
      // Up to 3 s for a press to count (a busy computer runs few frames), and 300 ms more in which nothing may follow.
      const fires = async n => { await until(async () => (await game.job("verify-hotkey")).fires >= n, { timeout: 3000, every: 40, soft: true }); await sleep(300); return await game.job("verify-hotkey"); };
      await controls.tryKey("K"); const one = (await fires(1)).fires;
      await controls.tryKey("J"); await sleep(300); const other = (await game.job("verify-hotkey")).fires; await controls.tryKey("K"); const two = await fires(2);
      const wait = until(cond.key("F7"), { timeout: 3000, soft: true }); await sleep(100); await controls.tryKey("F7"); const waited = await wait;
      const car = await spawn.vehicle("emerus", { inside: false, at: (await me.pos()).map((v, i) => i ? v : v + 60) });
      const r = await game.when({ close: cond.near(car, me, 15), gone: cond.gone(car) }, { then: [["GET_CLOCK_HOURS"]], for: 8000, name: "verify-close" });
      await sleep(150); const far = await game.job("verify-close"); await car.setPos((await me.pos()).map((v, i) => i ? v : v + 6)); await sleep(250); const near = await game.job("verify-close");
      const rules = (await game.rules()).map(x => x.name); await game.stopRule("verify-hotkey"); await car.delete();
      log(before, one, two, waited, r, far.fires, near, rules);
      return before === 0 && one === 1 && other === 1 && two.fires === 2 && two.by === "it" && !!waited && far.fires === 0 && near.fires === 1 && near.by === "close" && near.state === "fired" && rules.includes("verify-hotkey")` },
];
