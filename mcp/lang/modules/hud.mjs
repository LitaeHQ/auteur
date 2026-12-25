// The game's own HUD: objectives, hints, subtitles, notices, button prompts the player answers, and text labels.
export const api = [
  { name: 'hud.objective', sig: 'hud.objective(text, { seconds = 8 } = {})  |  hud.subtitle(text, { seconds = 4 })  |  hud.hint(text, { title, seconds = 6 })  |  hud.tip(text, { seconds = 5 })  |  hud.toast(text, { seconds = 5 })  |  hud.clear(shown)', returns: '{ kind, id, seconds, state }', changes: 'screen',
    tags: ['message', 'show an objective', 'objective on screen', 'objective', 'mission text', 'subtitle', 'help text', 'notification', 'show text', 'caption', 'dialogue line', 'toast', 'HUD', 'UI'],
    summary: 'Show text through the game\'s own HUD, in its own style: the objective line, a subtitle, a hint box with an optional title, a tip or a toast (the game takes a toast, but none was ever seen on this build: use a tip). hud.clear(result) takes it down early. The objective is read back ("verified"); it is refused while the game shows one of its own. For free text anywhere on the screen, live numbers included, use game.hud.',
    example: 'const o = await hud.objective("Get to the marina"); await hud.subtitle("Jason: You hear that?", { seconds: 3 }); return o' },
  { name: 'hud.ask', sig: 'hud.ask(choices, { seconds = 20 } = {})', returns: '{ choice, index, button, state } (choice null when nobody pressed)', changes: 'screen', tags: ['prompt', 'button', 'choice', 'ask the player', 'press to', 'interact', 'menu', 'question', 'input'],
    summary: 'Put 1 to 4 of the game\'s own button prompts on the screen (A, X, Y, LT in that order; their keyboard keys work too) and wait for the player to press one. The prompts go away by themselves, also when the script stops.',
    example: 'const a = await hud.ask(["Get in", "Walk away"], { seconds: 15 }); if (a.index === 0) await hud.subtitle("Buckle up."); return a' },
  { name: 'hud.label', sig: 'hud.label(name)  |  hud.label(name, text)  |  hud.label(name, null)', returns: '{ label, text, before?, state }', changes: 'text label', tags: ['rename', 'game text', 'translate', 'change text', 'label', 'string'],
    summary: 'The text the game shows for one of its labels (a name such as "CT_CONTACTS", or its hash); with text the game shows yours instead everywhere it uses that label, null gives its own back.', example: 'return await hud.label("CT_CONTACTS")' },
];
export function install({ op, req, GtaError }) {
  const show = kind => async (text, { seconds = { objective: 8, subtitle: 4, hint: 6, tip: 5, toast: 5 }[kind], title } = {}) => {
    if (typeof text !== 'string' || !text.trim()) throw new GtaError(`hud.${kind}(text): a text to show.`);
    const r = await op('hud.show', { kind, text, seconds, ...(title ? { title } : {}) });
    // The game gives it a number, but in ten pictures over its whole time no toast was ever there (a hint and a tip were).
    return kind === 'toast' && r?.state === 'dispatched' ? { ...r, reason: 'the game took it, but it was never seen on the screen on this build: hud.tip shows' } : r;
  };
  return { globals: { hud: {
    objective: show('objective'), subtitle: show('subtitle'), hint: show('hint'), tip: show('tip'), toast: show('toast'),
    async clear(shown) { if (!shown?.kind) throw new GtaError('hud.clear(shown): what hud.objective, hint, subtitle, tip or toast gave back.'); return await op('hud.clear', { kind: shown.kind, shown: shown.id }); },
    async ask(choices, { seconds = 20 } = {}) {
      const r = await req('hud.ask', { choices: [].concat(choices).map(String), ms: seconds * 1000 }, { timeout: seconds * 1000 + 5000 });
      if (r.state !== 'verified' && r.state !== 'timed_out') throw new GtaError(`hud.ask: ${r.reason || r.state}`);
      return { ...r.value, state: r.state };
    },
    async label(name, text) { return await op('hud.label', { label: name, ...(text === undefined ? {} : text === null ? { reset: true } : { text: String(text) }) }); },
  } } };
}
export const checks = [
  { name: 'game: an objective is shown and read back, and a prompt nobody presses ends by itself', in: ['game'], changes: true, code: 'const o = await hud.objective("Auteur check", { seconds: 2 }); await hud.clear(o); const s = await hud.subtitle("A subtitle", { seconds: 1 }); const a = await hud.ask(["Yes", "No"], { seconds: 1 }); log(o, s, a); return o.state === "verified" && s.id > 0 && a.choice === null && a.state === "timed_out"' },
  { name: 'game: a label is changed and given back', in: ['game'], changes: true, code: 'const was = await hud.label("CT_CONTACTS"); const now = await hud.label("CT_CONTACTS", "Auteur"); const back = await hud.label("CT_CONTACTS", null); log(was, now, back); return now.text === "Auteur" && back.text === was.text && was.text.length > 0' },
];
