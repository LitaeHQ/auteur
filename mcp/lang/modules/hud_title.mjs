// Titles: the user's own words large on the screen, in a font of their choice, with a fade (addon/src/engine/titles.cpp).
import { parseColour } from './materials.mjs';

// What people call a font, and a family that Windows has for it.
const FONTS = { plain: 'Segoe UI Semibold', typewriter: 'Courier New', block: 'Impact', serif: 'Georgia', handwriting: 'Segoe Script', comic: 'Comic Sans MS', code: 'Consolas', elegant: 'Garamond', horror: 'Chiller', western: 'Rockwell' };
const PLACES = { top: [0.5, 0.08], middle: [0.5, 0.44], center: [0.5, 0.44], bottom: [0.5, 0.82] };

export const api = [
  { name: 'hud.title', sig: 'hud.title(text, { seconds = 4, fade: number | [in, out] = 0.6, font = "plain", size = 0.06, color = "#FFFFFF", at = "middle", type, shadow = true, bold, italic, name = "title" } = {})  |  hud.title(null, { name })', returns: '{ name, seconds, font, widthShare, state, reason? }', changes: 'screen',
    tags: ['title', 'title card', 'chapter title', 'big text', 'text that fades', 'fade out text', 'typewriter font', 'font', 'intro title', 'credits', 'the end', 'subtitle in yellow', 'bigger text', 'colored text', 'letters one by one', 'caption', 'mission passed text'],
    summary: `Words of your own large on the screen, over the game and in videos of it. at: "top", "middle", "bottom" or [x, y] as shares of the screen (the text is centered there). size: height as a share of the screen. fade: seconds to come in and to go, or [in, out]; seconds is the whole time. font: ${Object.keys(FONTS).join(', ')}, any family Windows has, or a .ttf or .otf file. type: letters a second, one after another as on a typewriter. A line break starts a new line. Up to 12 at once by their names; the same name replaces, null takes it away at once. The game's own subtitles keep their look. A picture of a covered window shows the words in the plain font.`,
    example: 'return await hud.title("Chapter 3: The Debt", { at: "bottom", font: "typewriter", seconds: 5, fade: [0.5, 1], type: 14 })' },
];

export function install({ op, sleep, GtaError, round }) {
  const wrong = why => { throw new GtaError(`hud.title: ${why}`); };
  const between = (v, lo, hi, what) => (Number.isFinite(v) && v >= lo && v <= hi ? v : wrong(`${what} is a number from ${lo} to ${hi}.`));
  const ALLOWED = ['seconds', 'fade', 'font', 'size', 'color', 'colour', 'at', 'type', 'shadow', 'bold', 'italic', 'name'];
  return { into: { hud: {
    async title(text, o = {}) {
      const extra = Object.keys(o).filter(k => !ALLOWED.includes(k));
      if (extra.length) wrong(`unknown option ${extra.join(', ')}. Allowed: ${ALLOWED.join(', ')}.`);
      const { seconds = 4, fade = 0.6, font = 'plain', size = 0.06, at = 'middle', type, shadow = true, bold, italic = false, name = 'title' } = o;
      const parts = i => (i ? `${name}/${i + 1}` : String(name));
      if (text === null) { let gone = false; for (let i = 0; i < 6; i++) gone = (await op('title.clear', { name: parts(i) })).cleared || gone; return { name, cleared: gone, state: 'verified' }; }
      if (typeof text !== 'string' || !text.trim()) wrong('a text to show, or null to take one away.');
      const lines = text.split('\n'); if (lines.length > 6) wrong('at most 6 lines.');
      between(seconds, 0.2, 600, 'seconds'); between(size, 0.01, 0.4, 'size');
      const [into, out] = Array.isArray(fade) ? fade : [fade, fade]; between(into, 0, 60, 'fade'); between(out, 0, 60, 'fade');
      if (into + out > seconds) wrong(`it comes in and goes in ${round(into + out, 2)} s, longer than the ${seconds} s it shows: a shorter fade or more seconds.`);
      if (type !== undefined) between(type, 1, 200, 'type (letters a second)');
      const place = Array.isArray(at) ? at : PLACES[at]; if (!place || place.length !== 2 || !place.every(v => Number.isFinite(v) && v >= 0 && v <= 1)) wrong('at is "top", "middle", "bottom" or [x, y] with shares of the screen from 0 to 1.');
      if (typeof font !== 'string' || !font.trim()) wrong(`font is one of ${Object.keys(FONTS).join(', ')}, a family or a font file.`);
      const c = parseColour(o.color ?? o.colour ?? '#FFFFFF', 'hud.title', GtaError).rgba, rgb = c.slice(0, 3).reduce((a, v) => a * 256 + Math.round(v * 255), 0);
      const family = Object.hasOwn(FONTS, font.toLowerCase()) ? FONTS[font.toLowerCase()] : font;
      for (let i = lines.length; i < 6; i++) await op('title.clear', { name: parts(i) });
      let found = true;
      for (const [i, line] of lines.entries()) {
        if (!line.trim()) { await op('title.clear', { name: parts(i) }); continue; }
        const r = await op('title.show', { name: parts(i), text: line, x: place[0], y: place[1] + (i - (at === 'bottom' ? lines.length - 1 : 0)) * size * 1.3, size, align: 1, font: family, weight: bold === undefined ? 0 : bold ? 700 : 400, italic: !!italic, rgb, alpha: c[3], shadow: shadow ? 0.6 : 0, inMs: into * 1000, holdMs: (seconds - into - out) * 1000, outMs: out * 1000, letterMs: type ? 1000 / type : 0 });
        found = found && r.fontFound;
      }
      const first = parts(lines.findIndex(l => l.trim()));
      let now = await op('title.state', { name: first });
      for (let i = 0; i < 10 && now.showing && !(now.frames > 1); i++) { await sleep(40); now = await op('title.state', { name: first }); }
      const drawn = now.frames > 1, wide = drawn && now.width > 1;
      return { name, seconds, font: found ? family : FONTS.plain, widthShare: round(now.width ?? 0, 3), state: !drawn ? 'failed' : found && !wide ? 'verified' : 'partial',
        ...(!drawn ? { reason: 'it was drawn in no frame: is the game paused?' } : !found ? { reason: `this computer has no font "${font}": it shows in the plain one` } : wide ? { reason: 'it is wider than the screen: a smaller size, or a line break' } : {}) };
    },
  } } };
}

export const checks = [
  { name: 'a title is drawn frame after frame, fades and goes by itself', in: ['game'], changes: true, code: `const r = await hud.title("Auteur check", { seconds: 1.6, fade: [0.2, 0.8], font: "typewriter", at: "bottom" }); await sleep(400);
      const mid = await hud.title("Second", { name: "second", seconds: 5, type: 20, font: "serif" }), off = await hud.title(null, { name: "second" }); await sleep(1300); const gone = await hud.title(null); log(r, mid, off, gone);
      return r.state === "verified" && r.widthShare > 0.02 && mid.state === "verified" && off.cleared === true && gone.cleared === false` },
  { name: 'a title that makes no sense is refused, and a font nobody has is said', in: ['game'], changes: true, code: `let n = 0; for (const f of [() => hud.title(""), () => hud.title("x", { at: "left" }), () => hud.title("x", { seconds: 1, fade: 2 }), () => hud.title("x", { color: "no such color" }), () => hud.title("x", { sizes: 1 })]) try { await f() } catch { n++ } const r = await hud.title("x", { font: "No Such Font 77", seconds: 1, fade: 0 }); await hud.title(null); log(n, r); return n === 5 && r.state === "partial" && /no font/.test(r.reason)` },
];
