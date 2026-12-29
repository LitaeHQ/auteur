// Trials without a game: an agent writes its script against a simulator, and the finished scripts are run in the game
// later, one after another (batch.mjs --write and --play). Test games are few, and none may wait while an agent thinks.
import fs from 'node:fs';
import path from 'node:path';
import { runAsClient } from './blind.mjs';

const wait = ms => new Promise(r => setTimeout(r, ms));
const FENCE = '```';

// What the agent is told besides the player's sentence.
export const WRITER = `The game is not running at this moment. The run tool reaches a simulator in its place: people walk and cars drive in it, but it has no pictures and little scenery, nothing falls or flies there and no animation clip plays (keep the waits of a try-out short, and write nothing round a clip or a flight that only fails there), so what it answers says that a script holds together, not what the game will do. help, find and the reference are the real ones.
For each request write ONE script for the run tool that does the whole request in the real game, tried in the simulator where that helps. End your answer with that script alone in a ${FENCE}js block, after what you would tell the user. It is run once, as it stands, by someone who cannot change it. Handles from here do not exist there: a later script finds things again by the names you gave them or with world.find. A script that has to stay running after the request is answered starts with the line // background. When the game cannot do what is asked, say so and give no script.`;

export const followUp = sentence => `The script did it, and what it made is still there. The user now says: ${sentence}`;

const block = () => new RegExp(FENCE + '(?:js|javascript)?[ \\t]*\\r?\\n([\\s\\S]*?)' + FENCE, 'g');
export const scriptOf = answer => { const all = [...String(answer).matchAll(block())]; return all.length ? all.at(-1)[1].trim() : ''; };
export const wordsOf = answer => String(answer).replace(block(), '').trim();
export const staysRunning = script => /^\s*\/\/\s*background\b/i.test(script);

export const videosIn = text => [...new Set([...text.matchAll(/[A-Za-z]:[^"]+?\.mp4/g)].map(m => path.normalize(m[0].replaceAll('\\\\', '\\'))))]
  .map(p => ({ path: p, bytes: fs.statSync(p, { throwIfNoEntry: false })?.size ?? 0 }));

// The scripts of an agent in place of the agent. A script that stays running goes on beside the check.
export const openWritten = (written, refused) => (client, left = []) => ({
  async say(_, __, step, task) {
    const w = written.steps[step === task ? 0 : 1], answer = wordsOf(w.answer), t0 = Date.now();
    const said = { answer, code: w.script, refused: refused.test(answer) };
    if (!w.script) return { ...said, text: '', pictures: 0, videos: [], ended: 'success', error: null, playMs: 0 };
    const run = runAsClient(client, w.script, 170, child => left.push(child)), stays = staysRunning(w.script);
    // One that fails in its first seconds is a failure, also when it was meant to stay.
    const r = stays ? await Promise.race([run, wait(9000).then(() => ({ ok: true, value: null }))]) : await run;
    const text = [JSON.stringify(r.value ?? null), ...(r.logs ?? [])].join('\n');
    return { ...said, text, pictures: r.pictures ?? 0, videos: videosIn(text), ended: r.ok ? 'success' : 'error', error: r.error ?? null, value: text.slice(0, 1500), playMs: Date.now() - t0 };
  },
  // What still runs belongs to this trial and ends with it.
  async end() { for (const child of left) if (child.exitCode === null) child.kill(); },
});
