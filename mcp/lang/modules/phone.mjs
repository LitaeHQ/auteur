// The player's own phone (docs/phone.md): a message, a call and a screen of one's own on it. addon/src/engine/phone.cpp does it.
import fs from 'node:fs';
import path from 'node:path';
import { colourNamed } from '../colour_names.mjs';
import { sentence } from './voice.mjs';

// A call needs a recorded conversation of the game to run on (docs/phone.md). This one is the shop's: it is there in every story,
// and it is stopped before a word of it is heard.
const CARRIER = { conversation: '0x57AE365F', set: 'con_cubnau', speaker: '0xAFAE01DA' };

export const api = [
  { name: 'phone.message', sig: 'phone.message(text, { from, name, answers, wait = 0, seconds = 600, quiet = false } = {})', returns: '{ key, sender, text, onPhone, read, answered, answer?, leftS, saves, state }', changes: 'the phone; the game\'s saves wait until phone.clear()', required: ['state', 'key'],
    tags: ['text message', 'send a text', 'sms', 'text me', 'message on the phone', 'phone message', 'dm', 'fake text', 'incoming text', 'reply', 'phone'],
    summary: 'Send the player a text message with your own words, in the game\'s own Messages: it arrives with the game\'s card, can be opened, read and answered on the phone (me.press("phone") while the card is up opens it at the answers, "menu up" and "menu down" choose, "menu select" sends). from: a contact by the name on the phone (phone.contacts()); name: what that contact is called while the message is there, so it can come from anybody. answers: 1 to 3 texts the player can choose from; wait: seconds to wait for the choice, given in answer. After seconds, or with phone.clear(), it goes and the phone is as before; until then the game does not save. So nothing of it gets into the player\'s save: it also goes when the addon is unloaded, and closing the game leaves the save without it. saves says this, and what happens when the phone cannot be put back: no more saves until the game is closed.',
    example: 'const m = await phone.message("The boat leaves at nine. Are you in?", { name: "Harbour Master", answers: ["I will be there.", "Not tonight."], wait: 60 }); log(m.answer); return await phone.clear()' },
  { name: 'phone.messages', sig: 'phone.messages({ inside = false } = {})  |  phone.contacts()  |  phone.clear(message?)', returns: 'messages: { messages: [{ key, sender, text, read, answered }], savesWait, lastUnload }; contacts: { contacts: [{ contact, name, free }] }; clear: { taken, left, asBefore, state }', changes: 'clear: takes your messages off the phone',
    tags: ['phone', 'did they read it', 'was it answered', 'remove the message', 'contacts', 'who can text', 'clean up the phone'],
    summary: 'phone.messages(): the messages of yours that are on the phone, whether they were read and which answer was chosen (1 to 3). phone.contacts(): who can write to the character you play; free: how many messages each has left with 0, 1, 2 and 3 answers. phone.clear(): takes yours off and puts back every message, what was read and the order of the threads (asBefore says whether it is so). inside: true adds a sum over all that the phone holds, to compare before and after. The game\'s own messages: story.phone().',
    example: 'const { messages } = await phone.messages(); await phone.clear(); return messages.map(m => [m.text, m.read, m.answered])' },
  { name: 'phone.call', sig: 'phone.call({ from, name, lines, ring = 25, answer = false, voice, subtitles = true, hangUp = true })  |  phone.call()  |  phone.hangUp()', returns: '{ answered, said, call, ended, state, reason? }', changes: 'the phone rings', required: ['state'],
    tags: ['phone call', 'call me', 'ring the phone', 'incoming call', 'telephone', 'someone calls', 'phone rings', 'hang up', 'talk on the phone'],
    summary: 'Let the player\'s phone ring with a call of your own, on the game\'s own call screen, and speak your lines when it is answered. lines: a text the caller says, or a list of texts and { me: "what the player says" }; spoken by a computer voice, with subtitles. from: a contact, name: how the caller is called. The player answers with the phone button (me.press("phone"), about 4 s after the ring, when the button stands beside the card; earlier presses can be lost) and turns down with me.press("PHONE_NOTIFICATION_REJECT"); answer: true answers for them. hangUp: false leaves the line open: phone.hangUp() ends it, and so does the end of the connection. The saves wait during the call. phone.call() says how a call stands, the game\'s own too.',
    example: 'return await phone.call({ name: "Harbour Master", lines: ["The boat is early.", { me: "How early?" }, "It is here."], answer: true })' },
  { name: 'phone.screen', sig: 'phone.screen({ title, text, picture, color = "white", background = "black", accent } , { stay = false } = {})  |  phone.screen([items], { stay })  |  phone.screen(null)', returns: '{ shown, open, state, note? }', changes: 'what the phone in the player\'s hand shows',
    tags: ['phone screen', 'own app', 'photo on the phone', 'show a picture on the phone', 'fake app', 'phone display', 'map on the phone', 'selfie'],
    summary: 'Show a screen of your own on the phone in the player\'s hand: a title, text and a picture file (a photo: shot() gives one), or a list of items { rect | text | picture, x, y, w, h, size, color, align } with 0 to 1 across and down. It is drawn over the phone\'s screen and seen while the phone is out (me.press("phone")); the buttons still work what lies under it. A phone that was out before the first screen of a session is put away and taken out once, for it cannot be drawn on otherwise. null gives the phone\'s own screen back, as does the end of the script unless stay: true.',
    example: 'await me.press("phone"); await phone.screen({ title: "HARBOUR", text: "Next boat 21:00\\nPier 4", background: "navy", accent: "orange" }); await sleep(2000); await shot(); return await phone.screen(null)' },
];

export function install({ op, req, GtaError, sleep, globals, s: session }) {
  const colour = (c, what) => {
    const rgb = /^#[0-9a-f]{6}$/i.test(c) ? [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16)) : Array.isArray(c) && c.length === 3 ? c.map(Number) : typeof c === 'string' ? colourNamed(c) : null;
    if (!rgb || rgb.some(v => !(v >= 0 && v <= 255))) throw new GtaError(`phone.screen: ${what} is a colour name, "#RRGGBB" or [r, g, b].`);
    return ((rgb[0] << 24 | rgb[1] << 16 | rgb[2] << 8) >>> 0) + 255;
  };
  const picture = p => {
    const file = path.resolve(String(p?.path ?? p?.saved ?? p));
    if (!fs.existsSync(file)) throw new GtaError(`phone.screen: there is no picture ${JSON.stringify(file)}. It needs the whole path of a PNG or JPEG.`);
    return file;
  };
  const item = i => {
    const { rect, text, picture: pic, color = rect ? 'black' : 'white', align = 'left', size = 0.045, x = 0, y = 0, w = 1, h = 1, opacity = 1 } = i;
    const at = { x, y, w, h };
    if (pic !== undefined) return [{ kind: 'image', path: picture(pic), ...at, opacity }];
    if (text !== undefined) return String(text).split('\n').map((line, n) => ({ kind: 'text', text: line, x, y: y + n * size * 1.35, size, align: { left: 0, center: 1, right: 2 }[align] ?? 0, rgba: colour(color, 'color') }));
    return [{ kind: 'rect', ...at, rgba: colour(color, 'color') }];
  };
  const page = ({ title, text, picture: pic, color = 'white', background = 'black', accent }) => {
    if (title === undefined && text === undefined && pic === undefined) throw new GtaError('phone.screen({ title, text, picture }): at least one of them, a list of items, or null.');
    const out = [{ rect: true, color: background }];
    if (accent && title !== undefined) out.push({ rect: true, y: 0.08, h: 0.12, color: accent });
    // A picture lies across the whole phone in its middle; words go under it.
    if (pic !== undefined) out.push({ picture: pic, y: title === undefined ? 0.2 : 0.23, h: 0.28 });
    if (title !== undefined) out.push({ text: title, x: 0.5, y: 0.105, size: 0.055, align: 'center', color });
    if (text !== undefined) out.push({ text, x: 0.5, y: pic === undefined ? 0.3 : 0.56, size: 0.038, align: 'center', color });
    return out;
  };
  const callIs = async () => await op('phone.call', { do: 'state' });
  const callUntil = async (what, ms) => { for (const end = Date.now() + ms; ; await sleep(100)) { const c = await callIs(); if (what(c)) return c; if (Date.now() >= end) return null; } };

  const phone = {
    async message(text, { from, name, answers, wait = 0, seconds = 600, quiet = false } = {}) {
      if (typeof text !== 'string' || !text.trim()) throw new GtaError('phone.message(text): the words of the message.');
      const list = answers === undefined ? undefined : [].concat(answers).map(String);
      if (wait && !list) throw new GtaError('phone.message: wait waits for an answer, so give the answers the player can choose from.');
      const m = await op('phone.message', { text, ...(from ? { from } : {}), ...(name ? { name: String(name) } : {}), ...(list ? { answers: list } : {}), seconds: Math.max(seconds, wait + 5), ...(quiet ? { quiet: true } : {}) });
      if (!wait) return m;
      for (const end = Date.now() + wait * 1000; Date.now() < end; await sleep(250)) {
        const now = (await phone.messages()).messages.find(x => x.key === m.key);
        if (!now?.onPhone) return { ...m, ...now, answer: null, state: 'partial', reason: 'the message is no longer on the phone' };
        if (now.answered) return { ...m, ...now, answer: list[now.answered - 1] };
      }
      return { ...m, ...(await phone.messages()).messages.find(x => x.key === m.key), answer: null, state: 'timed_out', reason: `nobody answered in ${wait} s` };
    },
    async messages({ inside = false } = {}) { return await op('phone.own', inside ? { inside: true } : {}); },
    async contacts() { return await op('phone.contacts', {}); },
    async clear(message) { return await op('phone.clear', message ? { key: message.key ?? message } : {}); },
    async hangUp() { const c = await op('phone.call', { do: 'hangup' }); return await callUntil(x => !x.on, 3000) ?? c; },
    async call(options) {
      if (options === undefined) return await callIs();
      const { from = '0x715D2C95', name, lines = [], ring = 25, answer = false, voice = 'male', subtitles = true, hangUp = true } = options;
      const said = [].concat(lines).map(l => typeof l === 'string' ? { them: l } : l);
      if (said.some(l => typeof (l?.them ?? l?.me) !== 'string')) throw new GtaError('phone.call: lines is a text, or a list of texts and { me: "what the player says" }.');
      const spoken = await Promise.all(said.map(l => l.them === undefined ? null : sentence(l.them, { voice, GtaError })));  // made before it rings: no silence on the line
      await op('phone.call', { do: 'ring', contact: from, ...(name ? { name: String(name) } : {}), ...CARRIER, silent: true });
      if (!await callUntil(c => c.call === 'ringing', 12000)) return { answered: false, said: 0, ...await callIs(), state: 'failed', reason: 'the game took the call, but the phone did not ring: the player may be in a mission, a scene or a call' };
      if (answer) { await callUntil(c => c.phase === 3, 5000); await sleep(1500); await op('phone.call', { do: 'answer' }); }
      const rang = Date.now(), open = await callUntil(c => c.phase === 5 || c.call === 'ended', ring * 1000);
      if (open?.call !== 'talking') { if (!open) await phone.hangUp().catch(() => {}); return { answered: false, said: 0, ...await callIs(), state: 'verified', reason: open ? `the call was turned down, or rang out: the game stopped ringing after ${Math.round((Date.now() - rang) / 1000)} s` : `nobody answered in ${ring} s` }; }
      let n = 0;
      for (const [i, l] of said.entries()) {
        if ((await callIs()).call !== 'talking') return { answered: true, said: n, ...await callIs(), state: 'partial', reason: 'the player hung up before the last line' };
        if (l.me !== undefined) await globals.me.say(l.me, { subtitle: subtitles });
        else {
          const { file, seconds } = spoken[i];
          if (subtitles) await globals.hud.subtitle(`${name ? name + ': ' : ''}${l.them}`, { seconds: Math.min(30, Math.max(1, seconds + 0.5)) });
          await globals.sound.play(file, { on: globals.me, offset: [0, 0, 0.7], range: 12 }).catch(e => { if (!/no sound can be played/.test(e.message)) throw e; });
          await sleep(seconds * 1000 + 350);
        }
        n++;
      }
      const end = hangUp ? await phone.hangUp() : await callIs();
      return { answered: true, said: n, ...end, state: hangUp ? end.call === 'ended' ? 'verified' : 'partial' : end.call === 'talking' ? 'verified' : 'partial' };
    },
    async screen(what, { stay = false } = {}) {
      if (what === undefined) return await op('phone.screen', {});
      if (what === null) return await op('phone.screen', { off: true });
      const items = (Array.isArray(what) ? what : page(what)).flatMap(item);
      if (!stay && !session.phoneEnds) { session.phoneEnds = true; (session.onEnd ??= []).push(() => req('phone.screen', { off: true, mine: true }, { timeout: 4000 })); }
      const r = await op('phone.screen', { items, ...(stay ? { stay: true } : {}) });
      const drawn = async ms => { for (const end = Date.now() + ms; ; await sleep(100)) { if ((await op('phone.screen', {})).open) return true; if (Date.now() >= end) return false; } };
      const out = async () => Number((await globals.native.batch([['_GET_MOBILE_PHONE_STATE_FOR_PED', globals.me]]))[0]) !== -1;
      if (r.open) return { ...r, state: 'verified' };
      if (!await out()) return r;
      // The game calls the phone out from the press of the button on, but it can take 3 s and more until it is up in the hand.
      if (await drawn(5000)) return { ...r, open: true, state: 'verified' };
      // ViceHook knows the phone's picture only from the moment the game makes it, which is when the phone comes out. One that was
      // out before anybody asked for a screen has to come out once more.
      for (let i = 0; i < 6 && await out(); i++) { await globals.me.press('menu back'); await sleep(500); }
      if (await out()) return { ...r, reason: 'the phone was out before the first screen and could not be put away: put it away and take it out again' };
      await sleep(1500);
      await globals.me.press('phone');
      const open = await drawn(8000);
      return { ...r, open, state: open ? 'verified' : 'partial', note: 'the phone was put away and taken out again to draw on it', ...(!open && { reason: 'the phone is out, but its picture was not found' }) };
    },
  };
  return { globals: { phone } };
}

export const checks = [
  { name: 'game: a message of one\'s own with two answers is on the phone, and the phone is as before once it is taken off', in: ['game'], changes: true, code: `const a = (await phone.messages({ inside: true })).inside;
      const m = await phone.message("Auteur check: are you in?", { name: "Auteur", answers: ["Yes", "No"], quiet: true, seconds: 60 });
      let on, held; try { on = (await phone.messages()).messages.find(x => x.key === m.key); held = (await phone.messages()).savesWait; } finally { await phone.clear(); }
      const z = (await phone.messages({ inside: true })).inside; log(m, on, held, a.sum, z.sum);
      return m.sender === "Auteur" && on.onPhone && !on.read && on.answered === null && held && z.sum === a.sum && z.used === a.used` },
  { name: 'game: a call of one\'s own rings, is answered, stays open and is hung up', in: ['game'], changes: true, waits: 'the line has to stay open by itself, so nothing is there to wait for', code: `const c = await phone.call({ name: "Auteur", lines: [], answer: true, hangUp: false }); await sleep(3000); const open = await phone.call(), over = await phone.hangUp(); log(c, open, over);
      return c.answered && open.call === "talking" && over.call === "ended" && over.ended === "hung up"` },
];
